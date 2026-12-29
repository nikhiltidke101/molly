import assert from "node:assert/strict";
import test from "node:test";
import type { Run } from "../db/runs";
import { runBlueprint } from "../agents/molly/run";
import type { SourceCheck } from "../agents/molly/trace";
import { fixture, read, write } from "./model";

test("workspace awaits each immutable trace snapshot and reuses the caller's ID through a recovered failure", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-28T03:30:00Z") });
  const events: Array<{ run: Run; checks: SourceCheck[] }> = [];
  const model = fixture(
    read,
    ["fetch_web", { urls: ["glean.com/blog"] }],
    ["fetch_web", { urls: ["glean.com/blog"] }],
    write("# Draft"),
  );
  let attempts = 0;
  const { report, markdown } = await runBlueprint("competitor-monitor", {
    id: "workspace-run",
    model,
    read: async (site) => {
      if (!attempts++) throw new Error("private provider details");
      return { url: "https://" + site, html: "<p>Glean updates</p>" };
    },
    async onRun(run, checks) {
      await new Promise((resolve) => setImmediate(resolve));
      events.push({ run, checks });
    },
  });
  assert.equal(report.id, "workspace-run");
  assert.deepEqual(report.window, { start: Date.now() - 86_400_000, end: Date.now() });
  assert.equal(events[0].run.id, report.id);
  assert.equal(events[0].run.steps[0].tools, undefined);
  assert.deepEqual(
    events.map(({ run }) => run.steps[0].tools?.length ?? 0),
    [0, 1, 2, 3, 4, 4],
  );
  assert.equal(events[2].checks.length, 1);
  assert.equal(events[2].checks[0].outcomes[0].error, "Page unavailable.");
  assert.equal(events[3].checks[1].evidence?.text, "Glean updates");
  assert.equal(events.at(-1)?.run.steps[0].finishedAt, Date.now());
  assert.doesNotMatch(JSON.stringify(events), /private provider details/);
  assert.match(markdown, /1 of \d+ watchlist pages read · 0 failed/);
});

test("a failed workspace run persists its final trace and returns no report", async () => {
  const events: Run[] = [];
  await assert.rejects(
    runBlueprint("competitor-monitor", {
      id: "failed-run",
      model: fixture(read, write("Nothing happened"), "Stopped"),
      async onRun(run) {
        events.push(run);
      },
    }),
    /Fetch at least one/,
  );
  const last = events.at(-1)!;
  assert.equal(last.id, "failed-run");
  assert.match(last.error!, /Fetch at least one/);
  assert.ok(last.finishedAt);
  assert.equal(last.result, undefined);
  assert.equal(last.steps[0].tools?.at(-1)?.error, last.error);
});
