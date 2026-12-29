import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fixture, read, write } from "./model";
import { migrations } from "../db/migrations";

import { runBlueprint } from "../agents/molly/run";
import { lastSuccessEnd, runs } from "../db/runs";
import { knowledge } from "../agents/molly/subagents/competitor_monitor/agent";
import { catchUpWindow, maxCatchUpHours, reportWindow } from "../agents/molly/reports";

function temporaryDatabase(t: TestContext, entries: unknown[] = []) {
  const old = process.env.MOLLY_DATA_DIR;
  const dir = mkdtempSync(join(tmpdir(), "molly-store-"));
  process.env.MOLLY_DATA_DIR = dir;
  const cwd = process.cwd();
  mkdirSync(join(dir, "blueprints"));
  mkdirSync(join(dir, "artifacts"));
  copyFileSync("blueprints/competitor-monitor.yaml", join(dir, "blueprints/competitor-monitor.yaml"));
  writeFileSync(join(dir, knowledge[0]), JSON.stringify(entries));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    if (old === undefined) delete process.env.MOLLY_DATA_DIR;
    else process.env.MOLLY_DATA_DIR = old;
    rmSync(dir, { recursive: true, force: true });
  });
  return join(dir, "reports.sqlite");
}

test("a fresh database is migrated forward, in WAL, with entity tables", (t) => {
  const file = temporaryDatabase(t);
  assert.deepEqual(runs(), []);
  const db = new DatabaseSync(file);
  const version = db.prepare("PRAGMA user_version").get() as { user_version: number };
  assert.equal(version.user_version, migrations.at(-1)!.version);
  const mode = db.prepare("PRAGMA journal_mode").get() as { journal_mode: string };
  assert.equal(mode.journal_mode, "wal");
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table'")
    .all()
    .map((row) => String(row.name));
  for (const table of [
    "accounts",
    "signals",
    "plays",
    "activities",
    "watermarks",
    "reports",
    "runs",
    "source_checks",
  ])
    assert.ok(tables.includes(table), table);
  db.close();
});

function seedWatermark(file: string, end: number) {
  const db = new DatabaseSync(file);
  try {
    db.prepare("INSERT OR REPLACE INTO watermarks VALUES (?,?,?)").run("competitor-monitor", end, end);
  } finally {
    db.close();
  }
}

test("migrations run once and keep existing rows", (t) => {
  const file = temporaryDatabase(t);
  runs();
  seedWatermark(file, 1_700_000_000_000);
  // Reopening the database must not re-apply a migration or lose the watermark.
  assert.equal(lastSuccessEnd("competitor-monitor"), 1_700_000_000_000);
  assert.equal(lastSuccessEnd("competitor-monitor"), 1_700_000_000_000);
  seedWatermark(file, 1_700_000_100_000);
  assert.equal(lastSuccessEnd("competitor-monitor"), 1_700_000_100_000);
  const db = new DatabaseSync(file);
  assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 3);
  db.close();
});

test("accounts and signals are keyed by domain, URL and content hash", (t) => {
  const file = temporaryDatabase(t);
  runs();
  const db = new DatabaseSync(file);
  db.exec("INSERT INTO accounts VALUES ('linear.app', 'Linear', 1, 1, 1)");
  assert.throws(() => db.exec("INSERT INTO accounts VALUES ('linear.app', 'Linear again', 0, 1, 1)"));
  db.exec(
    "INSERT INTO signals VALUES ('sig_a', 'url_a', 'evt_a', 'linear.app', 'https://linear.app/x', 'New', 'h1', 'linear.app/changelog', 1, 1, 1)",
  );
  // The same version of the same page is one signal.
  assert.throws(() =>
    db.exec(
      "INSERT INTO signals VALUES ('sig_b', 'url_a', 'evt_a', 'linear.app', 'https://linear.app/x', 'New', 'h1', 'linear.app/changelog', 1, 1, 1)",
    ),
  );
  // A rewritten page is a second version of the same URL.
  db.exec(
    "INSERT INTO signals VALUES ('sig_b', 'url_a', 'evt_b', 'linear.app', 'https://linear.app/x', 'Newer', 'h2', 'linear.app/changelog', 2, 2, 1)",
  );
  db.exec("INSERT INTO plays VALUES ('play_1', 'displacement', 'sig_b', 'linear.app', 'proposed', 1, 1)");
  assert.throws(() =>
    db.exec("INSERT INTO plays VALUES ('play_2', 'displacement', 'sig_b', 'linear.app', 'sent', 1, 1)"),
  );
  db.exec("INSERT INTO activities VALUES ('act_1', 'play_1', 'slack', 'queued', 'play_1:slack', NULL, 1, 1)");
  assert.throws(() =>
    db.exec(
      "INSERT INTO activities VALUES ('act_2', 'play_1', 'slack', 'queued', 'play_1:slack', NULL, 1, 1)",
    ),
  );
  db.close();
});

test("the catch-up window reaches back a missed day and stops at a week", () => {
  const end = Date.parse("2026-12-21T03:30:00Z");
  assert.deepEqual(catchUpWindow(undefined, end), reportWindow(end));
  // A watermark inside the normal lookback changes nothing.
  assert.deepEqual(catchUpWindow(end - 3 * 3_600_000, end), reportWindow(end));
  assert.equal(catchUpWindow(end - 3 * 86_400_000, end).start, end - 3 * 86_400_000);
  assert.equal(catchUpWindow(end - 30 * 86_400_000, end).start, end - maxCatchUpHours * 3_600_000);
  // A clock that moved backwards cannot open a future window.
  assert.deepEqual(catchUpWindow(end + 86_400_000, end), reportWindow(end));
});

test("a run after a sleeping Mac catches up and then returns to daily windows", async (t) => {
  const file = temporaryDatabase(t, [
    { name: "Linear", domain: "linear.app", sources: { web: ["linear.app/changelog"] } },
  ]);
  const threeDaysAgo = Date.now() - 3 * 86_400_000;
  runs();
  seedWatermark(file, threeDaysAgo);
  const model = fixture(read, write("# A"), read, write("# B"));
  const { report } = await runBlueprint("competitor-monitor", { model });
  assert.ok(report.window!.start <= threeDaysAgo);
  assert.match(
    JSON.stringify(model.doStreamCalls[0].prompt),
    new RegExp(new Date(threeDaysAgo).toISOString()),
  );
  assert.ok(lastSuccessEnd("competitor-monitor")! >= report.at);

  const second = (await runBlueprint("competitor-monitor", { model })).report;
  assert.equal(second.window!.start, second.at - 86_400_000);
});
