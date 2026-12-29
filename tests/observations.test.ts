import test from "node:test";
import assert from "node:assert/strict";
import { progress, readGoals } from "../db/goals";
import { candidates } from "../db/goals/extract";
import { saveItem } from "../lib/store";
import { goal, isolate, owner } from "./goal-fixtures";

for (const format of ["json", "csv"] as const) test("compares manual baseline with exact " + format + " evidence", async t => {
  isolate(t);
  const goalId = await owner({ type: "create", goal });
  await owner({ type: "measure", goalId, value: 1000, end: "2026-01-28" });
  const row = { subject: "/support", source: "GSC", windowDays: 28, filters: "US", end: "2026-02-25", clicks: 1120 };
  const rows = [row, { ...row, subject: "/pricing" }, { ...row, end: "2026-02-30" },
    { ...row, windowDays: 7 }, { ...row, source: "Other" }, { ...row, filters: "UK" }];
  const text = format === "json" ? JSON.stringify(rows)
    : [Object.keys(row), ...rows.map(r => Object.values(r))].map(r => r.join(",")).join("\n");
  const item = await saveItem({ name: "Data", kind: "document", format, text });
  const choices = candidates(goal, item);
  assert.equal(choices.length, 1);
  const { citation, field } = choices[0];
  assert.equal(citation.locator, format === "json" ? "json:/0/clicks" : "csv:2");
  const command = { type: "import" as const, goalId, citation, field, end: row.end, confirm: false };
  await assert.rejects(owner({ ...command, end: "2026-02-24" }), /matching/);
  await owner(command);
  await owner(command);
  const actual = (await readGoals()).goals[0];
  assert.equal(actual.observations.length, 2);
  assert.deepEqual(actual.observations.at(-1)?.citation, citation);
  assert.deepEqual(progress(actual), { current: 1120, delta: 120, percent: 12, met: false });
  await assert.rejects(owner({ type: "edit", goalId, goal: { ...goal, source: "Other" } }), /measurements/);
});

test("requires owner resolution for missing context, keeps estimates out and handles lower targets", async t => {
  isolate(t);
  const goalId = await owner({ type: "create", goal: { ...goal, metric: "position", target: 5, direction: "lower" } });
  await owner({ type: "measure", goalId, value: 11.2, end: "2026-01-28" });
  const item = await saveItem({ name: "Position", kind: "document", format: "json", text: '{"position":9}' });
  const command = { type: "import" as const, goalId, citation: { versionId: item.versionId, locator: "json:/position" },
    field: "position", end: "2026-02-25", confirm: true };
  await assert.rejects(owner({ ...command, confirm: false }), /Confirm/);
  await owner(command);
  await assert.rejects(owner({ ...command, end: "2026-02-26" }), /already/);
  const result = progress((await readGoals()).goals[0]);
  assert.equal(result.current, 9);
  assert.equal(result.met, false);
  await owner({type: "measure", goalId, value: 4.9, end: "2026-03-25"});
  assert.equal(progress((await readGoals()).goals[0]).met, true);
});
