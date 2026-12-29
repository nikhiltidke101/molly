import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "./migrations";
import { projectRoot } from "../agents/molly/artifacts";
import { summary, type Report } from "../agents/molly/reports";
import type { SourceCheck, ToolCall, Trigger } from "../agents/molly/trace";

export type StepTrace = {
  agent: string;
  tools?: ToolCall[];
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  signals?: number;
  model?: string;
  turns?: number;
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
    return work(db);
  } finally {
    db.close();
  }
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
    const row = db
      .prepare(
        `SELECT runs.data, runs.markdown, reports.data AS report
       FROM runs LEFT JOIN reports USING (id) WHERE runs.id=? AND runs.markdown IS NOT NULL`,
      )
      .get(id);
    if (row)
      return {
        run: decodeRun(String(row.data)),
        markdown: String(row.markdown),
        report: row.report ? (JSON.parse(String(row.report)) as Report) : undefined,
      };
  });
}

// The watermark records the end of the window covered by the last successful run,
// so a sleeping Mac catches up instead of silently dropping days.
export function lastSuccessEnd(name: string) {
  return withDatabase((db) => {
    const row = db.prepare("SELECT last_success_end FROM watermarks WHERE name=?").get(name);
    return row ? Number(row.last_success_end) : undefined;
  });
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

export function saveReport(run: Run, report: Report, document: string) {
  const completed = { ...run, finishedAt: Date.now(), result: summary(report) } satisfies Run;
  withDatabase((db) => {
    db.exec("BEGIN IMMEDIATE");
    db.prepare("INSERT INTO reports (id, data) VALUES (?, ?)").run(report.id, JSON.stringify(report));
    db.prepare("UPDATE runs SET data=?, markdown=? WHERE id=?").run(
      JSON.stringify(completed),
      document,
      run.id,
    );
    if (report.window) {
      db.prepare(
        `INSERT INTO watermarks (name, last_success_end, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET last_success_end = MAX(last_success_end, excluded.last_success_end),
          updated_at = excluded.updated_at`,
      ).run(run.blueprint, report.window.end, completed.finishedAt);
    }
    db.exec("COMMIT");
  });
}
