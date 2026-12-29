import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import postgres from "postgres";
import { migrate } from "./migrate";
import { del, get, put } from "@vercel/blob";
import { projectRoot } from "../agents/molly/artifacts";

// All reads and writes for a workspace share a database. The hosted app never
// falls back to ephemeral local files when provisioning is incomplete.
function hosted() {
  if (process.env.VERCEL || process.env.DATABASE_URL) {
    if (!process.env.DATABASE_URL) throw new Error("Missing workspace DATABASE_URL");
    return true;
  }
  return false;
}

let connection: Promise<ReturnType<typeof postgres>> | undefined;
function database() {
  if (!connection) {
    const sql = postgres(process.env.DATABASE_URL!, {
      max: 4,
      prepare: false,
      idle_timeout: 15,
      onnotice: () => {},
    });
    connection = migrate(sql)
      .then(() => sql)
      .catch(async (error) => {
        connection = undefined;
        await sql.end();
        throw error;
      });
  }
  return connection;
}

function local<T>(work: (db: DatabaseSync) => T): T {
  const root = process.env.MOLLY_DATA_DIR || join(projectRoot(), ".molly");
  mkdirSync(root, { recursive: true });
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  try {
    db.exec(
      "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS records (collection TEXT, id TEXT, body TEXT NOT NULL, PRIMARY KEY(collection,id))",
    );
    return work(db);
  } finally {
    db.close();
  }
}

export async function read<T>(collection: string, id: string): Promise<T | undefined> {
  const row = hosted()
    ? (
        await (await database())`SELECT body FROM molly_records WHERE collection=${collection} AND id=${id}`
      )[0]
    : local((db) => db.prepare("SELECT body FROM records WHERE collection=? AND id=?").get(collection, id));
  if (row?.body != null) return JSON.parse(String(row.body)) as T;
}

export async function list<T>(collection: string): Promise<T[]> {
  const rows = hosted()
    ? await (await database())`SELECT body FROM molly_records WHERE collection=${collection}`
    : local((db) => db.prepare("SELECT body FROM records WHERE collection=?").all(collection));
  return rows.map((row) => JSON.parse(String(row.body)) as T);
}

// The callback runs synchronously under a row lock, including the very first
// insert. External calls belong outside this transaction.
export async function update<T>(
  collection: string,
  id: string,
  change: (previous: T | undefined) => T,
): Promise<T> {
  if (hosted()) {
    const sql = await database();
    return (await sql.begin(async (tx) => {
      await tx`INSERT INTO molly_records (collection,id) VALUES (${collection},${id}) ON CONFLICT DO NOTHING`;
      const [row] =
        await tx`SELECT body FROM molly_records WHERE collection=${collection} AND id=${id} FOR UPDATE`;
      const value = change(row.body === null ? undefined : JSON.parse(row.body));
      await tx`UPDATE molly_records SET body=${JSON.stringify(value)} WHERE collection=${collection} AND id=${id}`;
      return value;
    })) as T;
  }
  return local((db) => {
    db.exec("BEGIN IMMEDIATE");
    const row = db.prepare("SELECT body FROM records WHERE collection=? AND id=?").get(collection, id);
    const value = change(row ? JSON.parse(String(row.body)) : undefined);
    db.prepare(
      "INSERT INTO records VALUES(?,?,?) ON CONFLICT(collection,id) DO UPDATE SET body=excluded.body",
    ).run(collection, id, JSON.stringify(value));
    db.exec("COMMIT");
    return value;
  });
}

function objectName(key: string) {
  if (!/^[a-zA-Z0-9_-]{1,150}$/.test(key)) throw new Error("Invalid object key");
  return "molly/" + key + ".json";
}

export async function putText(key: string, text: string) {
  const path = objectName(key);
  if (hosted()) {
    await put(path, text, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/json",
    });
  } else {
    await update<string>("objects", key, (previous) => {
      if (previous !== undefined) throw new Error("Object already exists");
      return text;
    });
  }
}
export async function getText(key: string) {
  const path = objectName(key);
  if (hosted()) {
    const blob = await get(path, { access: "private" });
    if (blob?.statusCode === 200) return new Response(blob.stream).text();
  } else {
    const text = await read<string>("objects", key);
    if (text !== undefined) return text;
  }
  throw new Error("Missing private object");
}
export async function deleteText(key: string) {
  const path = objectName(key);
  if (hosted()) await del(path);
  else local((db) => db.prepare("DELETE FROM records WHERE collection='objects' AND id=?").run(key));
}
