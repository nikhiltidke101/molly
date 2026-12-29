import { signals, summary, type Report } from "../agents/molly/reports";
import type { Run } from "./runs";
import type { DatabaseSync } from "node:sqlite";

// Forward-only schema changes. Each migration runs once, in order, inside a
// transaction, and the database records how far it has come in user_version.
export type Migration = { version: number; name: string; sql: string };

export const migrations: Migration[] = [
  {
    version: 1,
    name: "reports, runs, source checks",
    sql: `
      CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, data TEXT NOT NULL, markdown TEXT);
      CREATE TABLE IF NOT EXISTS source_checks (
        run_id TEXT NOT NULL, step INTEGER NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY (run_id, step)
      );
    `,
  },
  {
    version: 2,
    name: "accounts, signals, plays, activities",
    sql: `
      CREATE TABLE IF NOT EXISTS accounts (
        domain TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        own INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      -- One row per observed version of one URL. Natural keys, not run IDs.
      CREATE TABLE IF NOT EXISTS signals (
        signal_id TEXT PRIMARY KEY,
        url_key TEXT NOT NULL,
        event_key TEXT NOT NULL,
        domain TEXT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        source TEXT,
        published_at INTEGER,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS signals_version ON signals (url_key, content_hash);
      CREATE INDEX IF NOT EXISTS signals_domain ON signals (domain, published_at DESC);
      CREATE INDEX IF NOT EXISTS signals_event ON signals (event_key);
      CREATE TABLE IF NOT EXISTS plays (
        id TEXT PRIMARY KEY,
        play_key TEXT NOT NULL,
        signal_id TEXT REFERENCES signals (signal_id) ON DELETE SET NULL,
        account_domain TEXT,
        status TEXT NOT NULL DEFAULT 'proposed'
          CHECK (status IN ('proposed', 'approved', 'skipped', 'executed')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS plays_signal ON plays (signal_id);
      CREATE INDEX IF NOT EXISTS plays_account ON plays (account_domain, status);
      -- idempotency_key is what stops an approved play from acting twice.
      CREATE TABLE IF NOT EXISTS activities (
        id TEXT PRIMARY KEY,
        play_id TEXT REFERENCES plays (id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        detail TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS activities_play ON activities (play_id);
    `,
  },
  {
    version: 3,
    name: "watermarks",
    sql: `
      CREATE TABLE IF NOT EXISTS watermarks (
        name TEXT PRIMARY KEY,
        last_success_end INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `,
  },
];

export function migrate(db: DatabaseSync) {
  const row = db.prepare("PRAGMA user_version").get() as { user_version?: number } | undefined;
  const current = Number(row?.user_version ?? 0);
  for (const migration of migrations) {
    if (migration.version <= current) continue;
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(migration.sql);
      db.exec("PRAGMA user_version = " + migration.version);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  // Index pre-trace snapshots once, preserving the original JSON and leaving unknown times unset.
  const legacy = db.prepare("SELECT data FROM reports WHERE id NOT IN (SELECT id FROM runs)").all();
  for (const row of legacy) {
    const report: Report = JSON.parse(String(row.data));
    const result = summary(report);
    const run: Run = {
      id: report.id,
      at: report.at,
      version: report.version,
      blueprint: "competitor-monitor",
      steps: [{ agent: "competitor_monitor" }],
      result,
    };
    db.prepare("INSERT OR IGNORE INTO runs (id, data, markdown) VALUES (?, ?, ?)").run(
      report.id,
      JSON.stringify(run),
      snapshotText(report, result.title),
    );
  }
}

// Only records that have no saved Markdown ever use this migration.
function snapshotText(report: Report, title: string) {
  const lines = ["# " + title, "", new Date(report.at).toISOString()];
  for (const company of report.companies) {
    lines.push("", "## " + (company.own ? "Own moves · " : "") + company.name, "");
    for (const source of company.sources) {
      const items = signals(source, report.window);
      if (!items.length) {
        lines.push("- " + source.site + " — " + (source.error ?? source.unavailable?.note ?? "No updates"));
      }
      for (const item of items) {
        const label = item.title.replace(/[\[\]\\<>`*_]/g, "\\$&");
        const url = item.url.replaceAll("(", "%28").replaceAll(")", "%29");
        lines.push(`- [${label}](${url})${item.date ? " · " + item.date : ""}`);
      }
    }
  }
  return lines.join("\n") + "\n";
}
