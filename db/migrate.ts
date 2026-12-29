import type postgres from "postgres";

// Serialize cold starts across instances. A migration and its marker commit together.
export async function migrate(sql: ReturnType<typeof postgres>) {
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('molly.schema'))`;
    await tx`CREATE TABLE IF NOT EXISTS molly_schema (
      version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
    )`;
    const [applied] = await tx`SELECT version FROM molly_schema WHERE version=1`;
    if (!applied) {
      await tx`CREATE TABLE IF NOT EXISTS molly_records (
        collection text NOT NULL, id text NOT NULL, body text, PRIMARY KEY(collection,id)
      )`;
      await tx`INSERT INTO molly_schema (version) VALUES (1)`;
    }
  });
}
