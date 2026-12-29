import assert from "node:assert/strict";
import test from "node:test";
import { matchesPlan, workflowNodes } from "../app/blueprint/[slug]/workflow-model";
import type { Blueprint } from "../agents/molly/blueprints";
import type { Run } from "../db/runs";
import type { SourceCheck } from "../agents/molly/trace";

const plan: Blueprint = {
  name: "monitor",
  version: 1,
  lookbackHours: 24,
  schedule: { daily: "09:00", timezone: "Asia/Kolkata" },
  steps: [{ agent: "competitor_monitor", task: "Find updates" }],
  output: "report.md",
};
const run: Run = {
  id: "run-one",
  blueprint: plan.name,
  version: plan.version,
  at: 100,
  trigger: "direct",
  steps: [{ agent: "competitor_monitor", startedAt: 100 }],
};

test("the blueprint can be inspected without inventing run results", () => {
  const nodes = workflowNodes(plan);
  assert.deepEqual(
    nodes.map((node) => node.stage),
    ["Trigger", "Agent", "Output"],
  );
  assert.equal(nodes[0].title, "Daily at 9:00 AM IST");
  assert.equal(nodes[1].kind, plan.steps[0].agent);
  assert.equal(nodes[1].detail, plan.steps[0].task);
  assert.equal(nodes[2].kind, plan.output);
  assert.ok(nodes.every((node) => node.status === "idle"));
  assert.equal(nodes.at(-1)?.href, undefined);
  assert.equal(workflowNodes({ ...plan, schedule: undefined })[0].title, "Manual run");
});

test("steps follow YAML order, including repeated agents, with one trigger and one output", () => {
  const review = { agent: "review", task: "Review findings" };
  const steps = [review, plan.steps[0], review, plan.steps[0]];
  const nodes = workflowNodes({ ...plan, steps });
  assert.equal(nodes.length, 2 + steps.length);
  assert.deepEqual(
    nodes.slice(1).map((node) => node.kind),
    [...steps.map((s) => s.agent), plan.output],
  );
  assert.deepEqual(
    nodes.slice(1, -1).map((node) => node.detail),
    steps.map((s) => s.task),
  );
  assert.equal(new Set(nodes.map((node) => node.id)).size, nodes.length);
});

test("a completed report can have failed sources, unavailable X profiles and zero signals", () => {
  const checks: SourceCheck[] = [
    {
      site: "docs.example.org",
      reader: "http",
      outcomes: [
        { company: "Docs", extracted: 3, skipped: { undated: 2, outside: 1, unrelated: 0 }, items: [] },
      ],
    },
    {
      site: "down.example.org",
      reader: "http",
      outcomes: [{ company: "Down", error: "Timeout", items: [] }],
    },
    {
      site: "x.com/test",
      reader: "unavailable",
      outcomes: [{ company: "Test", unavailable: "Unavailable", items: [] }],
    },
  ];
  const completed: Run = {
    ...run,
    finishedAt: 300,
    steps: [
      {
        ...run.steps[0],
        finishedAt: 299,
        signals: 0,
        tools: [
          {
            name: "read_watchlist",
            artifact: "artifacts/watchlist.json",
            startedAt: 101,
            finishedAt: 103,
            result: { companies: 3, profiles: 1, pages: 2 },
          },
        ],
      },
    ],
    result: {
      id: run.id,
      at: run.at,
      title: "Test",
      checked: 1,
      unavailable: 1,
      total: 3,
      companies: 3,
      count: 0,
      baseline: true,
      window: { start: run.at - 36 * 3600000, end: run.at },
    },
  };
  const nodes = workflowNodes(plan, completed, new Map([[0, checks]]));
  const identity = ({ id, stage, title, kind }: (typeof nodes)[number]) => ({ id, stage, title, kind });
  assert.deepEqual(nodes.map(identity), workflowNodes(plan).map(identity));
  const [trigger, agent, output] = nodes;
  assert.equal(trigger.description, "Direct run");
  assert.equal(agent.edge, "1 run");
  assert.equal(nodes.length, 3);
  assert.equal(agent.status, "warning");
  assert.equal(agent.description, "1 of 3 sources read");
  assert.match(agent.stats, /Last 36 hours/);
  assert.match(agent.href!, /run=run-one#sources-0$/);
  assert.equal(output.edge, "0 signals");
  assert.equal(output.status, "success");
  assert.equal(output.href, "/reports/run-one");
});

test("a failed tool stops the flow and later subagents remain visible as skipped", () => {
  const review = { agent: "review", task: "Check results" };
  const multi = { ...plan, steps: [...plan.steps, review] };
  const failed: Run = {
    ...run,
    error: "Missing input",
    finishedAt: 104,
    steps: [
      {
        ...run.steps[0],
        error: "Missing input",
        finishedAt: 103,
        tools: [
          {
            name: "read_watchlist",
            artifact: "artifacts/watchlist.json",
            startedAt: 101,
            finishedAt: 102,
            error: "Missing input",
          },
        ],
      },
      { agent: review.agent },
    ],
  };
  assert.equal(matchesPlan(plan, failed), false);
  assert.equal(matchesPlan(multi, failed), true);
  assert.equal(matchesPlan(multi, { ...failed, version: 2 }), false);
  assert.equal(matchesPlan(multi, { ...failed, steps: [...failed.steps].reverse() }), false);
  const nodes = workflowNodes(multi, failed);
  assert.deepEqual(
    nodes.map((node) => node.status),
    ["success", "error", "skipped", "skipped"],
  );
  assert.equal(nodes.at(-2)?.kind, review.agent);
  assert.equal(nodes.at(-1)?.action, "View trace");
});
