// Run only on a disposable PostgreSQL database. Never select a deployment's URL implicitly.
import assert from "node:assert/strict";
import postgres from "postgres";
import { migrate } from "../db/migrate";
import { read, update } from "../db/workspace";

async function check() {
  const url = process.env.MOLLY_TEST_DATABASE_URL;
  if (!url || new URL(url).hostname !== "127.0.0.1" || new URL(url).pathname !== "/molly_test")
    throw new Error("Use a disposable molly_test database on 127.0.0.1.");
  process.env.DATABASE_URL = url;
  const sql = postgres(url, { onnotice: () => {} });
  const key = crypto.randomUUID();
  try {
    await Promise.all([migrate(sql), migrate(sql)]);
    const versions = await sql`SELECT version FROM molly_schema WHERE version=1`;
    assert.equal(versions.length, 1);
    await Promise.all(Array.from({ length: 16 }, () => update<number>("checks-test", key, (n = 0) => n + 1)));
    await assert.rejects(
      update<number>("checks-test", key, () => {
        throw new Error("rollback");
      }),
      /rollback/,
    );
    assert.equal(await read("checks-test", key), 16);
    const [row] = await sql`SELECT body FROM molly_records WHERE collection='checks-test' AND id=${key}`;
    assert.equal(row.body, "16");
    await sql`DELETE FROM molly_records WHERE collection='checks-test' AND id=${key}`;
    console.log("Migration replay, concurrent writes, rollback and independent read passed.");
  } finally {
    await sql.end();
  }
}
check().catch(() => {
  console.error("Check failed. Set MOLLY_TEST_DATABASE_URL to a disposable local molly_test database.");
  process.exitCode = 1;
});
