import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blueprint, blueprintSchema, nextRun, scheduleLabel } from "../agents/molly/blueprints";
import { reportFindings } from "../app/reports/[slug]/tracker";
import { fixture, read, write } from "./model";
import {
  isPublicAddress,
  publicUrl,
  PageError,
} from "../agents/molly/subagents/competitor_monitor/tools/fetch_web";
import { scheduledBlueprint, runBlueprint } from "../agents/molly/run";
import { syncSchedules } from "../scripts/schedules";
import { projectRoot } from "../agents/molly/artifacts";
import { lastSuccessEnd, runs, savedReport, sourceChecks } from "../db/runs";
import {
  knowledge,
  readAttached,
  type Entry,
} from "../agents/molly/subagents/competitor_monitor/tools/read_artifact";
import { instructions } from "../agents/molly/subagents/competitor_monitor/agent";
import { ArtifactError, readArtifact } from "../agents/molly/artifacts";
import { symlinkSync } from "node:fs";

function reportCount() {
  const db = new DatabaseSync(join(process.env.MOLLY_DATA_DIR!, "reports.sqlite"), { readOnly: true });
  try {
    return db.prepare("SELECT COUNT(*) AS count FROM reports").get()!.count;
  } finally {
    db.close();
  }
}

const [watchlistArtifact] = knowledge;
const loadWatchlist = () => readAttached({ path: watchlistArtifact }) as Entry[];
const watchlist = loadWatchlist();
const urls = ["linear.app/changelog", "linear.app/now"];
const linearWeb = [{ name: "Linear", sources: { web: urls, x: ["linear"] } }];
test("Eve and Molly resolve the same blueprint catalog and data root", () => {
  const root = process.cwd();
  try {
    for (const dir of [".", "agents", "agents/molly", "agents/molly/subagents/competitor_monitor"]) {
      process.chdir(join(root, dir));
      assert.equal(projectRoot(), root);
      assert.deepEqual(loadWatchlist(), watchlist);
      assert.equal(blueprint("competitor-monitor").plan.steps[0].agent, "competitor_monitor");
    }
  } finally {
    process.chdir(root);
  }
});

test("the shipped blueprint uses one registered monitor and produces one report", () => {
  const { plan } = blueprint("competitor-monitor");
  const [step] = plan.steps;
  assert.deepEqual(
    plan.steps.map((s) => s.agent),
    ["competitor_monitor"],
  );
  assert.equal(plan.output, "report.md");
  assert.ok(!("input" in plan));
  assert.throws(() => blueprintSchema.parse({ ...plan, input: watchlistArtifact }));
  assert.throws(() => blueprintSchema.parse({ ...plan, input: "../other.json" }));
  assert.equal(plan.lookbackHours, 24);
  assert.throws(() => blueprintSchema.parse({ ...plan, lookbackHours: 0 }));
  assert.throws(() => blueprintSchema.parse({ ...plan, steps: [] }));
  assert.throws(() => blueprintSchema.parse({ ...plan, steps: [{ ...step, agent: "drafter" }] }));
  assert.throws(() =>
    blueprintSchema.parse({ ...plan, steps: [{ ...step, options: { signalsPerPage: 0 } }] }),
  );
  assert.throws(() => blueprintSchema.parse({ ...plan, steps: [{ ...step, agent: "constructor" }] }));
  assert.throws(() => blueprint("../../missing"), /Unknown blueprint/);
  assert.equal(watchlist.filter((c) => c.own).length, 1);
  assert.equal(watchlist.length, new Set(watchlist.map((c) => c.name)).size);
  for (const company of watchlist) {
    for (const site of company.sources?.web ?? []) assert.equal(publicUrl(site).protocol, "https:");
    for (const handle of company.sources?.x ?? []) assert.match(handle, /^\w+$/);
  }
});

test("only public hosts are eligible, including after a redirect", () => {
  for (const input of [
    "http://127.1",
    "http://[::1]",
    "company.local",
    "ftp://example.com",
    "https://a:b@example.org",
    "https://example.com:123",
  ])
    assert.throws(() => publicUrl(input));
  for (const addr of ["10.1.2.3", "::1", "::ffff:127.0.0.1", "fc00::1", "169.254.169.254", "192.168.1.2"])
    assert.equal(isPublicAddress(addr), false);
  assert.equal(isPublicAddress("1.1.1.1"), true);
});

function temporaryDatabase(t: TestContext, entries: Entry[] = linearWeb) {
  const old = process.env.MOLLY_DATA_DIR;
  const dir = mkdtempSync(join(tmpdir(), "molly-report-"));
  process.env.MOLLY_DATA_DIR = dir;
  const cwd = process.cwd();
  mkdirSync(join(dir, "blueprints"));
  mkdirSync(join(dir, "artifacts"));
  copyFileSync("blueprints/competitor-monitor.yaml", join(dir, "blueprints/competitor-monitor.yaml"));
  writeFileSync(join(dir, watchlistArtifact), JSON.stringify(entries));
  process.chdir(dir);
  t.after(() => {
    process.chdir(cwd);
    if (old === undefined) delete process.env.MOLLY_DATA_DIR;
    else process.env.MOLLY_DATA_DIR = old;
    rmSync(dir, { recursive: true, force: true });
  });
  return join(dir, "reports.sqlite");
}
test("pre-trace reports stay available with their original IDs and no invented timings", (t) => {
  const db = new DatabaseSync(temporaryDatabase(t));
  const legacy = {
    id: "existing-report",
    at: 1700000000000,
    version: 1,
    companies: [
      {
        name: "Linear",
        own: false,
        sources: [{ site: "linear.app/now", baseline: true, items: [], error: "HTTP 403" }],
      },
    ],
  };
  db.exec("CREATE TABLE reports (id TEXT PRIMARY KEY, data TEXT NOT NULL)");
  db.prepare("INSERT INTO reports VALUES (?,?)").run(legacy.id, JSON.stringify(legacy));
  db.close();
  const saved = savedReport(legacy.id);
  assert.match(saved!.markdown, /Linear/);
  assert.match(saved!.markdown, /HTTP 403/);
  assert.equal(saved?.run.finishedAt, undefined);
  assert.equal(saved?.run.trigger, undefined);
  assert.equal(sourceChecks(legacy.id).size, 0);
  assert.equal(saved?.run.result?.total, 1);
  assert.equal(saved?.run.blueprint, "competitor-monitor");
  assert.deepEqual(saved?.report, legacy);
  assert.equal(runs().length, 1);
  assert.equal(savedReport("missing"), undefined);
});

test("a failed save leaves a failed run and rolls back the report", async (t) => {
  const file = temporaryDatabase(t);
  assert.deepEqual(runs(), []);
  const db = new DatabaseSync(file);
  db.exec(`CREATE TRIGGER fail_save BEFORE UPDATE OF markdown ON runs
    BEGIN SELECT RAISE(ABORT, 'test save failed'); END;`);
  db.close();
  await assert.rejects(
    runBlueprint("competitor-monitor", {
      model: fixture(read, ["fetch_web", { urls }], write("New issue templates")),
      read: async (site) => ({ url: "https://" + site, html: "<h2>New issue templates</h2>" }),
    }),
    /test save failed/,
  );
  const [failed] = runs();
  assert.ok(failed.error);
  assert.equal(sourceChecks(failed.id).get(0)?.length, 2);
  assert.equal(failed.result, undefined);
  assert.equal(savedReport(failed.id), undefined);
  assert.equal(lastSuccessEnd(failed.blueprint), undefined);
  assert.equal(reportCount(), 0);
});

test("the next 9 AM India run rolls over at the boundary, including on New Year’s Eve", () => {
  const { plan } = blueprint("competitor-monitor");
  const schedule = plan.schedule!;
  const daily = scheduledBlueprint(plan.name, schedule);
  assert.equal(daily.cron, "0 9 * * *");
  assert.equal(daily.timezone, "Asia/Kolkata");
  assert.equal(scheduleLabel(schedule), "Daily at 9:00 AM IST");
  const nine = Date.parse("2026-12-31T03:30:00.000Z");
  const tomorrow = Date.parse("2027-01-01T09:00:00+05:30");
  assert.equal(nextRun(schedule, nine - 1), nine);
  assert.equal(nextRun(schedule, nine), tomorrow);
  assert.equal(nextRun(schedule, nine + 1), tomorrow);
  assert.equal(nextRun(schedule, Date.parse("2027-01-01T00:05:00+05:30")), tomorrow);
});
test("schedules belong to blueprints, with one Eve timer per scheduled plan and none for manual plans", (t) => {
  temporaryDatabase(t);
  const { plan } = blueprint("competitor-monitor");
  const schedule = { daily: "16:45", timezone: "America/New_York" };
  const other = { ...plan, name: "other", schedule, steps: [...plan.steps, ...plan.steps] };
  const manual = blueprintSchema.parse({ ...plan, name: "manual", schedule: undefined });
  const dir = "generated";
  syncSchedules([plan, other, manual], dir);
  assert.deepEqual(readdirSync(dir).sort(), ["competitor-monitor.ts", "other.ts"]);
  syncSchedules([manual, other], dir);
  assert.deepEqual(readdirSync(dir), ["other.ts"]);
  assert.equal(scheduledBlueprint(other.name, schedule).cron, "45 16 * * *");
  assert.equal(scheduleLabel(schedule), "Daily at 4:45 PM America/New_York");
  assert.equal(nextRun(schedule, Date.parse("2026-07-01T00:00Z")), Date.parse("2026-07-01T20:45Z"));
  assert.equal(nextRun(schedule, Date.parse("2026-12-01T00:00Z")), Date.parse("2026-12-01T21:45Z"));
  for (const invalid of [{ daily: "24:01" }, { daily: "09:60" }, { timezone: "Unknown/Zone" }]) {
    assert.throws(() => blueprintSchema.parse({ ...plan, schedule: { ...schedule, ...invalid } }));
  }
  assert.throws(() => blueprintSchema.parse({ ...plan, steps: [{ ...plan.steps[0], schedule }] }));
});

test("the model reads the JSON, selects its own tools and saves only evidence-backed Markdown", async (t) => {
  temporaryDatabase(t);
  const date = new Date(Date.now() - 60_000).toISOString();
  const doc = "# My own report\n\nA custom outline, with [evidence](https://linear.app/launch).\n";
  const model = fixture(
    read,
    ["fetch_web", { urls }],
    write(doc, [
      {
        company: "Linear",
        url: "https://linear.app/launch",
        title: "Agent selected this item",
        date,
      },
    ]),
  );
  const { report, markdown } = await runBlueprint("competitor-monitor", {
    model,
    trigger: "dashboard",
    read: async (site, record) => {
      record({ method: "GET", url: "https://" + site, startedAt: Date.now(), durationMs: 5, status: 200 });
      return {
        url: "https://" + site,
        html:
          '<article><h2><a href="/launch">Agent selected this item</a></h2><time datetime="' +
          date +
          '">Jan</time></article>',
      };
    },
  });
  assert.match(markdown, /Agent selected this item/);
  assert.doesNotMatch(markdown, /My own report/);
  const saved = savedReport(report.id)!;
  assert.equal(saved.markdown, markdown);
  assert.match(saved.run.result?.title ?? "", /^Competitor updates/);
  assert.equal(saved.run.trigger, "dashboard");
  assert.equal(saved.run.steps[0].turns, 3);
  assert.deepEqual(
    saved.run.steps[0].tools?.map((t) => t.name),
    ["read_artifact", "fetch_web", "write_artifact"],
  );
  assert.equal(sourceChecks(report.id).get(0)?.length, 2);
  assert.equal(sourceChecks(report.id).get(0)?.[0].requests?.[0].status, 200);
  assert.equal(sourceChecks(report.id).get(0)?.[0].outcomes[0].items[0].title, "Agent selected this item");
  assert.deepEqual(reportFindings(saved.report), [
    { company: "Linear", title: "Agent selected this item", url: "https://linear.app/launch" },
  ]);
  assert.match(JSON.stringify(model.doStreamCalls[1].prompt), /linear.app\/changelog/);
  assert.match(JSON.stringify(model.doStreamCalls[2].prompt), /Agent selected this item/);
  assert.equal(model.doStreamCalls.length, 3);
});

test("the agent receives its prompt, rereads its knowledge and cannot skip fetches", async (t) => {
  temporaryDatabase(t);
  const model = fixture(
    read,
    write("# First"),
    "Stopped",
    read,
    ["fetch_web", { urls: ["example.org"] }],
    write("# Second"),
  );
  const readPage = async (site: string) => ({ url: "https://" + site, html: "<h1>News</h1>" });
  await assert.rejects(runBlueprint("competitor-monitor", { model, read: readPage }), /Fetch at least one/);
  writeFileSync(watchlistArtifact, JSON.stringify([{ name: "Beta", sources: { web: ["example.org"] } }]));
  const second = await runBlueprint("competitor-monitor", { model, read: readPage });
  assert.ok(JSON.stringify(model.doStreamCalls[3].prompt).includes(JSON.stringify(instructions)));
  assert.match(JSON.stringify(model.doStreamCalls[4].prompt), /Beta/);
  assert.equal(reportCount(), 1);
  assert.match(second.markdown, /1 of 1 watchlist/);
  assert.equal(second.report.companies[0].name, "Beta");
  assert.equal(sourceChecks(second.report.id).size, 1);
});

test("no implicit save on plain text, missing input, path escapes or fabricated evidence", async (t) => {
  temporaryDatabase(t);
  for (const model of [
    fixture(read, "Here is the Markdown"),
    fixture(write("No read"), "Stopped"),
    fixture(["read_artifact", { path: "artifacts/other.json" }], "Stopped"),
    fixture(
      read,
      write("Bad reference", [{ company: "Linear", url: "https://unverified.org/", title: "fake" }]),
      "Stopped",
    ),
  ])
    await assert.rejects(runBlueprint("competitor-monitor", { model }));
  writeFileSync(watchlistArtifact, "invalid");
  await assert.rejects(
    runBlueprint("competitor-monitor", { model: fixture(read, "Cannot continue") }),
    /invalid JSON/,
  );
  assert.equal(runs().length, 5);
  assert.ok(runs().every((run) => run.error && run.finishedAt && !savedReport(run.id)));
  assert.equal(reportCount(), 0);
});

test("scheduled runs use the model and earlier steps hand off without publishing", async (t) => {
  temporaryDatabase(t);
  const { plan } = blueprint("competitor-monitor");
  const model = fixture("A handoff in the agent's words", read, ["fetch_web", { urls }], write("# Final"));
  writeFileSync(
    "blueprints/competitor-monitor.yaml",
    JSON.stringify({ ...plan, steps: [...plan.steps, ...plan.steps] }),
  );
  await runBlueprint(plan.name, {
    trigger: "scheduled",
    model,
    read: async (site) => ({ url: "https://" + site, html: "<h1>News</h1>" }),
  });
  assert.ok(!JSON.stringify(model.doStreamCalls[0].tools).includes("write_artifact"));
  assert.match(JSON.stringify(model.doStreamCalls[1].prompt), /A handoff/);
  const [run] = runs();
  assert.equal(run.trigger, "scheduled");
  assert.equal(run.steps.length, 2);
  assert.match(savedReport(run.id)?.markdown ?? "", /2 of 2 watchlist/);
  assert.equal(reportCount(), 1);
});

test("the agent can recover from an unavailable source without exposing provider details", async (t) => {
  temporaryDatabase(t);
  const model = fixture(read, ["fetch_web", { urls }], write("# Limited coverage"));
  const { report } = await runBlueprint("competitor-monitor", {
    model,
    read: async (site) => {
      if (site.endsWith("/now")) throw new Error("sensitive");
      throw new PageError("HTTP 403");
    },
  });
  assert.match(savedReport(report.id)!.markdown, /Insufficient evidence/);
  const checks = sourceChecks(report.id).get(0)!;
  assert.equal(checks.length, 2);
  assert.match(JSON.stringify(checks), /HTTP 403/);
  assert.doesNotMatch(JSON.stringify(checks) + JSON.stringify(model.doStreamCalls), /sensitive/);
});

test("the web tool accepts HTTPS for a bare watchlist address and still checks the full path", async (t) => {
  temporaryDatabase(t);
  const requested: string[] = [];
  const model = fixture(
    read,
    [
      "fetch_web",
      {
        urls: [
          "https://linear.app/now",
          "linear.app/now",
          "https://linear.app/other",
          "http://linear.app/now",
        ],
      },
    ],
    write("# Coverage"),
  );
  const { report } = await runBlueprint("competitor-monitor", {
    model,
    read: async (site) => {
      requested.push(site);
      return { url: "https://" + site, html: "<p>Release notes</p>" };
    },
  });
  assert.deepEqual(requested, ["linear.app/now"]);
  assert.equal(savedReport(report.id)?.run.result?.checked, 1);
  assert.equal(
    sourceChecks(report.id)
      .get(0)
      ?.filter((c) => c.outcomes[0].error).length,
    2,
  );
});

test("the web tool skips unlisted URLs without making a request", async (t) => {
  temporaryDatabase(t);
  const model = fixture(
    read,
    ["fetch_web", { urls: ["unknown.example"] }],
    write("# Limited coverage"),
    "Stopped",
  );
  const reader = t.mock.fn(async () => {
    throw new Error("Unexpected request");
  });
  await assert.rejects(runBlueprint("competitor-monitor", { model, read: reader }), /Fetch at least one/);
  assert.equal(reader.mock.callCount(), 0);
  assert.equal(sourceChecks(runs()[0].id).get(0)?.[0].requests?.length, 0);
  assert.match(JSON.stringify(model.doStreamCalls[2].prompt), /exact web address/);
  assert.equal(reportCount(), 0);
});

test("a rejected reference can be corrected before the one successful publication", async (t) => {
  temporaryDatabase(t);
  const model = fixture(
    read,
    ["fetch_web", { urls }],
    write("Invalid", [
      { company: "A", title: "Fake", url: "https://unverified.org/", date: new Date().toISOString() },
    ]),
    write("# No evidence"),
  );
  const { report } = await runBlueprint("competitor-monitor", {
    model,
    read: async (site) => ({ url: "https://" + site, html: "<h1>News</h1>" }),
  });
  const saved = savedReport(report.id)!;
  assert.match(saved.markdown, /No verified/);
  assert.equal(reportCount(), 1);
  assert.match(saved.run.steps[0].tools?.[2].error ?? "", /Invalid evidence/);
  assert.equal(saved.run.steps[0].tools?.[3].error, undefined);
});

test("read_artifact handles arbitrary JSON and refuses path escapes, symlinks and unsupported files", (t) => {
  temporaryDatabase(t);
  mkdirSync("artifacts/brand");
  writeFileSync("artifacts/brand/brief.json", '{"style":"plain"}');
  writeFileSync("artifacts/bad.json", "{");
  writeFileSync("outside.json", "{}");
  symlinkSync("../outside.json", "artifacts/out.json");
  symlinkSync("..", "artifacts/link");
  assert.deepEqual(readArtifact.execute({ path: "artifacts/brand/brief.json" }), { style: "plain" });
  for (const path of [
    "../outside.json",
    "artifacts/../outside.json",
    "/tmp/secret.json",
    "artifacts/brief.md",
    "artifacts/bad.json",
    "artifacts/missing.json",
    "artifacts/out.json",
    "artifacts/link/outside.json",
  ]) {
    assert.throws(() => readArtifact.execute({ path }), ArtifactError);
  }
});
