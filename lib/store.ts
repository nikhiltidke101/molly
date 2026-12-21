import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "./migrations";
import { projectRoot } from "./paths";
import { markdown, summary, type Report } from "./report";
import type { SourceCheck, ToolCall, Trigger } from "./trace";

export type StepTrace = {
  agent: string;
  tools?: ToolCall[];
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  signals?: number;
};

// One run can produce one report. They share an ID so a report always links back to its trace.
export type Run = {
  id: string;
  at: number;
  blueprint: string;
  trigger?: Trigger;
  version: number;
  steps: StepTrace[];
  input?: { companies: string[]; includeX: boolean };
  finishedAt?: number;
  result?: ReturnType<typeof summary>;
  error?: string;
};

function withDatabase<T>(work: (db: DatabaseSync) => T) {
  const dir = process.env.MOLLY_DATA_DIR || join(projectRoot(), ".molly");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "reports.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
    try {
      // A scheduler run can hold the file; keep the existing journal rather than
      // failing the run. WAL is persistent once this succeeds.
      db.exec("PRAGMA journal_mode=WAL");
    } catch {}
    migrate(db);
    // Index pre-trace snapshots once, preserving the original JSON and leaving unknown times unset.
    const legacy = db.prepare("SELECT data FROM reports WHERE id NOT IN (SELECT id FROM runs)").all();
    for (const row of legacy) {
      const report: Report = JSON.parse(String(row.data));
      const run: Run = {
        id: report.id,
        at: report.at,
        version: report.version,
        blueprint: "competitor-monitor",
        steps: [{ agent: "competitor_monitor" }],
        result: summary(report),
      };
      db.prepare("INSERT OR IGNORE INTO runs (id, data, markdown) VALUES (?, ?, ?)").run(
        report.id,
        JSON.stringify(run),
        markdown(report),
      );
    }
    return work(db);
  } finally {
    db.close();
  }
}

export function reports(id?: string): Report[] {
  return withDatabase((db) => {
    const rows = id
      ? db.prepare("SELECT data FROM reports WHERE id=?").all(id)
      : db.prepare("SELECT data FROM reports ORDER BY rowid DESC").all();
    return rows.map((row) => JSON.parse(String(row.data)));
  });
}

// Earlier versions stored the single agent directly on the run.
function decodeRun(data: string): Run {
  const run = JSON.parse(data);
  return { ...run, steps: run.steps ?? [{ agent: run.agent }] };
}

export function runs(): Run[] {
  return withDatabase((db) =>
    db
      .prepare("SELECT data FROM runs ORDER BY rowid DESC")
      .all()
      .map((row) => decodeRun(String(row.data))),
  );
}

// Request details are loaded only for the selected run, never for the whole report list.
export function saveChecks(runId: string, step: number, checks: SourceCheck[]) {
  withDatabase((db) =>
    db
      .prepare("INSERT INTO source_checks (run_id, step, data) VALUES (?, ?, ?)")
      .run(runId, step, JSON.stringify(checks)),
  );
}

export function sourceChecks(runId: string) {
  return withDatabase((db) => {
    const rows = db.prepare("SELECT step, data FROM source_checks WHERE run_id=? ORDER BY step").all(runId);
    const checks = new Map<number, SourceCheck[]>();
    for (const row of rows) checks.set(Number(row.step), JSON.parse(String(row.data)));
    return checks;
  });
}

export function savedReport(id: string) {
  return withDatabase((db) => {
    const row = db.prepare("SELECT data, markdown FROM runs WHERE id=? AND markdown IS NOT NULL").get(id);
    if (row) return { run: decodeRun(String(row.data)), markdown: String(row.markdown) };
  });
}

export function reportHistory(blueprint: string): Report[] {
  return withDatabase((db) =>
    db
      .prepare(
        `SELECT reports.data FROM reports JOIN runs ON runs.id = reports.id
      WHERE json_extract(runs.data, '$.blueprint') = ? ORDER BY reports.rowid DESC`,
      )
      .all(blueprint)
      .map((row) => JSON.parse(String(row.data))),
  );
}

// The watermark records the end of the window covered by the last successful run,
// so a sleeping Mac catches up instead of silently dropping days.
export function lastSuccessEnd(name: string) {
  return withDatabase((db) => {
    const row = db.prepare("SELECT last_success_end FROM watermarks WHERE name=?").get(name);
    return row ? Number(row.last_success_end) : undefined;
  });
}

export function recordSuccess(name: string, at: number) {
  withDatabase((db) =>
    db
      .prepare(
        `INSERT INTO watermarks (name, last_success_end, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET last_success_end = excluded.last_success_end,
        updated_at = excluded.updated_at`,
      )
      .run(name, at, Date.now()),
  );
}

export function saveRun(run: Run) {
  withDatabase((db) =>
    db
      .prepare(
        `INSERT INTO runs (id, data) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
      )
      .run(run.id, JSON.stringify(run)),
  );
}

export function saveReport(run: Run, report: Report) {
  const document = markdown(report);
  const completed: Run = { ...run, finishedAt: Date.now(), result: summary(report) };
  withDatabase((db) => {
    db.exec("BEGIN IMMEDIATE");
    db.prepare("INSERT INTO reports (id, data) VALUES (?, ?)").run(report.id, JSON.stringify(report));
    db.prepare("UPDATE runs SET data=?, markdown=? WHERE id=?").run(
      JSON.stringify(completed),
      document,
      run.id,
    );
    db.exec("COMMIT");
  });
  return document;
}
