import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { DatabaseSync } from "node:sqlite";
import https from "node:https";
import { Readable } from "node:stream";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolContext } from "eve/tools";
import { blueprint, blueprintSchema, blueprints, type Blueprint } from "../lib/blueprint";
import { extract } from "../agents/molly/subagents/competitor_monitor/lib/extract";
import { markdown, summary } from "../lib/report";
import { reportWindow } from "../lib/window";
import { recentUpdates } from "../agents/molly/subagents/competitor_monitor/lib/dates";
import { scanWatchlist, optionsSchema } from "../agents/molly/subagents/competitor_monitor/lib/monitor";
import { subagents, type PageReader } from "../agents/molly/lib/subagents";
import { scheduledBlueprint } from "../agents/molly/lib/schedule";
import generateReportTool from "../agents/molly/tools/generate_report";
import scanSourcesTool from "../agents/molly/subagents/competitor_monitor/tools/scan_sources";
import { nextRun, scheduleLabel } from "../lib/schedule";
import { syncSchedules } from "../scripts/schedules";
import { runBlueprint } from "../lib/runner";
import { projectRoot } from "../lib/paths";
import { reports, runs, savedReport, sourceChecks } from "../lib/store";
import { isPublicAddress, PageError, publicUrl } from "../agents/molly/subagents/competitor_monitor/lib/web";
import {
  loadWatchlist,
  watchlistArtifact,
  WatchlistError,
  type WatchlistInput,
} from "../lib/watchlist";
import { readWatchlist } from "../agents/molly/subagents/competitor_monitor/tools/read_watchlist";

const watchlist = loadWatchlist();
const linear = watchlist.find((c) => c.name === "Linear")!;
const linearWeb = [{ ...linear, x: [], feeds: [] }];
const sharedNews = watchlist
  .filter((c) => ["Edra", "Future Secure AI"].includes(c.name))
  .map((c) => ({ ...c, x: [] }));
const generateReport = async (read: PageReader) =>
  (await runBlueprint("competitor-monitor", { read })).report;

test("Eve and Molly resolve the same blueprint catalog and data root", () => {
  const root = process.cwd();
  try {
    for (const dir of [".", "agents", "agents/molly", "agents/molly/subagents/competitor_monitor"]) {
      process.chdir(join(root, dir));
      assert.equal(projectRoot(), root);
      assert.deepEqual(readWatchlist.execute(), watchlist);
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
  assert.equal(plan.input, watchlistArtifact);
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
    for (const site of company.pages) assert.equal(publicUrl(site).protocol, "https:");
    for (const handle of company.x) assert.match(handle, /^\w+$/);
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

const page = (html: string) => ({
  url: "https://example.org/blog",
  html: "<html><body>" + html + "</body></html>",
});
const entry = (title: string, date: string) =>
  `<article><time datetime="${date}"></time><h2><a href="/news/${encodeURIComponent(title)}">${title}</a></h2></article>`;
const recent = (title: string) => entry(title, new Date(Date.now() - 3_600_000).toISOString());

test("extracts linked updates and price signals without scripts, menus or unsafe links", () => {
  const html = page(
    '<nav><h2>Ignore this header</h2></nav><h2><a href="/release">New support integrations</a></h2><script>Ignore()</script><h2><a href="javascript:alert()">A feature update</a></h2>',
  );
  const items = extract("Example", "example.org/blog", html);
  assert.deepEqual(
    items.map((i) => i.url),
    ["https://example.org/release", "https://example.org/blog"],
  );
  assert.equal(
    extract("Example", "example.org/pricing", page("<h2>Pro plan</h2><p>$42/month</p>"))[0].title,
    "Pro · $42/month",
  );
});

test("X evidence must link to a post by the handle being watched", () => {
  const post = (name: string) =>
    '<article><a href="/' +
    name +
    '/status/123">Dec 4</a><div data-testid="tweetText">New feature announced</div></article>';
  const data = { ...page(post("other") + post("glean")), url: "https://x.com/glean" };
  const items = extract("Glean", "x.com/glean", data);
  assert.equal(items.length, 1);
  assert.equal(items[0].url, "https://x.com/glean/status/123");
  assert.throws(() => extract("Glean", "x.com/glean", { ...data, html: post("other") }), PageError);
});

test("shared news is fetched once and matched to the correct company", async () => {
  let reads = 0;
  const companies = await scanWatchlist(sharedNews, {
    read: async (site) => {
      if (site === "dealroom.co/news") {
        reads++;
        return page(recent("Edra raises a new round") + recent("Unrelated startup launches"));
      }
      throw new PageError("Offline");
    },
  });
  const report = { companies, id: "example", at: 0, version: 1 };
  assert.equal(reads, 1);
  assert.equal(summary(report).count, 1);
  assert.equal(summary(report).checked, 1);
  assert.equal(report.companies.find((c) => c.name === "Edra")?.sources[1].items.length, 1);
  assert.doesNotMatch(markdown(report), /Unrelated/);
});

function temporaryDatabase(t: TestContext, entries: WatchlistInput = linearWeb) {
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

test("overlapping windows keep recent releases, preserve history and skip failed comparison snapshots", async (t) => {
  temporaryDatabase(
    t,
    watchlist.filter((c) => c.name === "Claude Enterprise").map((c) => ({ ...c, x: [] })),
  );
  const original = async () => page(recent("New team controls"));
  const first = await generateReport(original);
  assert.equal(summary(first).count, 1);
  const failed = await generateReport(async () => {
    throw new PageError("HTTP 403");
  });
  assert.equal(summary(failed).checked, 0);
  assert.match(markdown(failed), /No sources could be read/);
  assert.equal(failed.companies[0].sources[0].error, "HTTP 403");
  const repeated = await generateReport(original);
  assert.equal(summary(repeated).count, 1);
  assert.equal(repeated.companies[0].sources[0].items[0].changed, false);
  const changed = await generateReport(async () =>
    page(recent("Manage user groups") + recent("New team controls")),
  );
  assert.equal(summary(changed).count, 2);
  assert.match(markdown(changed), /Manage user groups/);
  assert.match(markdown(changed), /New team controls/);
  assert.equal(reports().length, 4);
  assert.match(markdown(reports(first.id)[0]), /New team controls/);
});

test("a pending run becomes a timed trace linked to its immutable Markdown", async (t) => {
  temporaryDatabase(t);
  const input = { companies: ["Linear"], includeX: false };
  const pending = generateReport(async (site) => {
    if (site.endsWith("/now")) throw new PageError("HTTP 403");
    return page(recent("New issue templates"));
  });
  const [started] = runs();
  assert.deepEqual(started.input, input);
  assert.equal(started.blueprint, "competitor-monitor");
  assert.equal(started.steps[0].agent, "competitor_monitor");
  assert.ok(started.steps[0].startedAt);
  assert.equal(started.result, undefined);
  assert.equal(savedReport(started.id), undefined);

  const report = await pending;
  const [completed] = runs();
  assert.equal(completed.trigger, "direct");
  const checks = sourceChecks(started.id).get(0)!;
  assert.equal(checks.length, 2);
  assert.ok(checks.every((check) => check.reader === "custom" && !check.requests?.length));
  assert.equal(checks.find((c) => c.site.endsWith("/now"))?.outcomes[0].error, "HTTP 403");
  assert.equal(report.id, started.id);
  assert.ok(completed.finishedAt! >= started.at);
  assert.ok(completed.steps[0].finishedAt! >= completed.steps[0].startedAt!);
  assert.equal(completed.result?.checked, 1);
  assert.equal(completed.result?.total, 2);
  assert.equal(savedReport(started.id)?.markdown, markdown(report));
  for (const source of reports(started.id)[0].companies[0].sources) {
    assert.ok(source.startedAt! >= started.at);
    assert.ok(source.durationMs! >= 0);
  }
  const second = await generateReport(async () => page(recent("Other update")));
  assert.deepEqual(
    runs().map((run) => run.id),
    [second.id, started.id],
  );
  assert.equal(savedReport(started.id)?.markdown, markdown(report));
});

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
  assert.equal(saved?.markdown, markdown(legacy));
  assert.equal(saved?.run.finishedAt, undefined);
  assert.equal(saved?.run.trigger, undefined);
  assert.equal(sourceChecks(legacy.id).size, 0);
  assert.equal(saved?.run.result?.total, 1);
  assert.equal(saved?.run.blueprint, "competitor-monitor");
  assert.deepEqual(reports(), [legacy]);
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
    generateReport(async () => page(recent("New issue templates"))),
    /test save failed/,
  );
  const [failed] = runs();
  assert.ok(failed.error);
  assert.equal(sourceChecks(failed.id).get(0)?.length, 2);
  assert.equal(failed.result, undefined);
  assert.equal(savedReport(failed.id), undefined);
  assert.deepEqual(reports(), []);
});

// Exercise the same YAML discovery and validation as the UI without changing the real catalog.
async function withCatalog(plans: Blueprint[], test: () => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), "molly-catalog-"));
  const previous = process.cwd();
  try {
    mkdirSync(join(root, "blueprints"));
    mkdirSync(join(root, "artifacts"));
    copyFileSync(watchlistArtifact, join(root, watchlistArtifact));
    for (const plan of plans) {
      writeFileSync(join(root, "blueprints", plan.name + ".yaml"), JSON.stringify(plan));
    }
    process.chdir(root);
    await test();
  } finally {
    process.chdir(previous);
    rmSync(root, { recursive: true, force: true });
  }
}

test("two registered agents hand off findings in order, save one report and isolate baselines", async (t) => {
  temporaryDatabase(t);
  const read = async () => page(recent("New issue templates") + recent("Workspace settings"));
  await generateReport(read);
  const { plan } = blueprint("competitor-monitor");
  subagents.fixture = {
    options: optionsSchema,
    run: async ({ previous, task }) => {
      assert.equal(task, "Select the first source");
      assert.equal(previous[0].sources[0].items.length, 1);
      assert.equal(previous[0].sources[0].baseline, true);
      return previous.map((c) => ({ ...c, sources: c.sources.slice(0, 1) }));
    },
  };
  t.after(() => {
    delete subagents.fixture;
  });
  const second = {
    ...plan,
    name: "weekly-test",
    steps: [
      { ...plan.steps[0], options: { signalsPerPage: 1 } },
      { agent: "fixture", task: "Select the first source", options: {} },
    ],
  };
  await withCatalog([plan, second], async () => {
    assert.deepEqual(
      blueprints().map((item) => item.plan.name),
      ["competitor-monitor", "weekly-test"],
    );
    const { report, markdown: document } = await runBlueprint("weekly-test", { read });
    assert.equal(summary(report).total, 1);
    assert.equal(reports().length, 2);
    assert.equal(savedReport(report.id)?.markdown, document);
  });
  const [run] = runs();
  assert.equal(run.blueprint, "weekly-test");
  assert.deepEqual(
    run.steps.map((s) => s.agent),
    ["competitor_monitor", "fixture"],
  );
  assert.ok(run.steps[0].finishedAt! <= run.steps[1].startedAt!);
  assert.deepEqual([...sourceChecks(run.id).keys()], [0]);
});

test("an agent failure stops later steps and preserves the trace without publishing", async (t) => {
  temporaryDatabase(t);
  const { plan } = blueprint("competitor-monitor");
  const [step] = plan.steps;
  const mock = t.mock.method(subagents.competitor_monitor, "run", async () => {
    throw new Error("offline");
  });
  await withCatalog([{ ...plan, steps: [step, step] }], async () => {
    await assert.rejects(runBlueprint(plan.name), /offline/);
  });
  assert.equal(mock.mock.callCount(), 1);
  const [run] = runs();
  assert.ok(run.steps[0].error);
  assert.equal(run.steps[1].startedAt, undefined);
  assert.equal(savedReport(run.id), undefined);
  assert.deepEqual(reports(), []);
});

const end = Date.parse("2026-12-18T08:00:00Z");
const window24 = reportWindow(end);

test("filter before limiting and deduplicating, with inclusive cutoff and explicit offsets", () => {
  const html = [
    entry("Pinned announcement", "2023-11-01T02:00:00Z"),
    entry("Just expired", "2026-12-17T07:59:59.999Z"),
    entry("Future rollout", "2026-12-18T08:00:00.001Z"),
    entry("New workspace permissions", "2026-12-10T07:59:59Z"),
    entry("Exactly one day ago", "2026-12-17T13:30:00+05:30"),
    entry("New workspace permissions", "2026-12-18T08:00:00Z"),
    entry("US release", "2026-12-17T16:00:00-08:00"),
  ].join("");
  const candidates = extract("Linear", "linear.app/changelog", page(html));
  const { items, skipped } = recentUpdates(candidates, window24, 3);
  assert.deepEqual(
    items.map((i) => i.title),
    ["New workspace permissions", "US release", "Exactly one day ago"],
  );
  assert.equal(skipped.outside, 4);
  assert.equal(recentUpdates(candidates, window24, 1).items[0].title, "New workspace permissions");
});

test("skip undated, ambiguous, invalid and future dates, and label today's date-only releases", () => {
  const found = recentUpdates(
    [undefined, "not a date", "Dec 17, 2026", "2026-12-19", "2026-02-31", "Dec 182026", "2026-12-18"].map(
      (date, i) => ({ title: "Release " + i, date, url: "https://example.org/" + i }),
    ),
    window24,
    10,
  );
  assert.deepEqual(
    found.items.map((i) => i.title),
    ["Release 5", "Release 6"],
  );
  assert.match(found.items[0].date!, /date only/);
  assert.deepEqual(found.skipped, { outside: 2, undated: 3, unrelated: 0 });
});

test("just after midnight in IST only yesterday's entries with a precise recent time qualify", () => {
  const afterMidnight = reportWindow(Date.parse("2026-12-18T00:01:00+05:30"));
  const { items } = recentUpdates(
    [
      { title: "Today in IST", date: "2026-12-18", url: "https://example.org/today" },
      { title: "Yesterday", date: "2026-12-17", url: "https://example.org/yesterday" },
      { title: "Yesterday evening", date: "2026-12-17T18:29:00Z", url: "https://example.org/evening" },
    ],
    afterMidnight,
    3,
  );
  assert.deepEqual(
    items.map((item) => item.title),
    ["Today in IST", "Yesterday evening"],
  );
});

test("a dated changelog section and a card's own modification time apply to the right releases", () => {
  const html = page(`<main>
    <section><h2>December 18, 2026</h2><h3>Faster team search</h3></section>
    <article><h2>Undated project list</h2></article>
    <article><h2><a href="/release/">Editing improvements</a></h2>
      <time itemprop="datePublished" datetime="2021-01-01T08:00:00Z"></time>
      <time itemprop="dateModified" datetime="2026-12-18T07:40:00Z"></time></article>
    <article><a href="/blog/search"><h2>Separate old release</h2></a><time datetime="2026-10-14"></time></article>
  </main>`);
  const { items } = recentUpdates(extract("Linear", "linear.app/changelog", html), window24, 3);
  assert.deepEqual(
    items.map((i) => i.title),
    ["Editing improvements", "Faster team search"],
  );
});

test("X uses post creation time, explicit timestamps and relative ages without a stale pinned post taking a slot", () => {
  const post = (id: string, date: string, title: string) =>
    `<article><a href="/linear/status/${id}">${date}</a><div data-testid="tweetText">${title}</div></article>`;
  const html =
    post("2130790323647631450", "2h", "Old pinned post") +
    post("2133638791797567549", "12h", "Recent timestamp from ID") +
    post("123", '<time datetime="2026-12-18T07:00:00Z">1h</time>', "Precise timestamp") +
    post("124", "14m", "Relative timestamp");
  const candidates = extract("Linear", "x.com/linear", { ...page(html), url: "https://x.com/linear" });
  const { items } = recentUpdates(candidates, window24, 3);
  assert.deepEqual(
    items.map((i) => i.title),
    ["Relative timestamp", "Precise timestamp", "Recent timestamp from ID"],
  );
  assert.equal(items[0].date, "14m before scan");
});

test("on X only current announcements count toward the limit", async () => {
  const posts = [
    "Time for coffee with the team",
    "Two weeks ago we released a dashboard",
    "Here is everything we shipped this year",
    "We will launch a new feature next week",
    "Introducing external sharing",
    "You can now assign documents to teams",
  ].map(
    (title, i) =>
      `<article><a href="/linear/status/${i + 1}">${i + 1}h</a><div data-testid="tweetText">${title}</div></article>`,
  );
  const [company] = await scanWatchlist([linear], {
    read: async (site) => {
      if (site !== "x.com/linear") throw new PageError("Offline");
      return { ...page(posts.join("")), url: "https://x.com/linear" };
    },
    window: window24,
    options: { xSources: "read" },
  });
  const source = company.sources.find((s) => s.site === "x.com/linear")!;
  assert.equal(source.skipped?.unrelated, 4);
  assert.deepEqual(
    source.items.map((item) => item.title),
    ["Introducing external sharing", "You can now assign documents to teams"],
  );
});

test("first run excludes stale and undated content while recording readable sources and a clear empty report", async (t) => {
  temporaryDatabase(t);
  const report = await generateReport(async () =>
    page(entry("Ancient release", "2002-01-01") + "<h2>Evergreen marketing text</h2>"),
  );
  assert.equal(report.window?.end, report.at);
  assert.equal(report.window?.start, report.at - 86_400_000);
  assert.equal(summary(report).checked, 2);
  assert.equal(summary(report).count, 0);
  assert.equal(runs()[0].steps[0].signals, 0);
  assert.deepEqual(report.companies[0].sources[0].skipped, { outside: 1, undated: 1, unrelated: 0 });
  const doc = savedReport(report.id)!.markdown;
  assert.match(doc, /Last 24 hours/);
  assert.match(doc, /No releases or updates could be confirmed/);
  assert.doesNotMatch(doc, /Ancient|Evergreen|First observation|baseline/);
});

test("trace records real GET attempts, HTTP errors and unreadable X profiles", async (t) => {
  temporaryDatabase(t, [{ ...linear, feeds: [] }]);
  const html = page(recent("New team controls") + entry("Older release", "2001-02-03")).html;
  const get = t.mock.method(
    https,
    "get",
    (url: URL, _options: unknown, respond: (value: unknown) => void) => {
      const statusCode =
        url.pathname === "/changelog" ? 301 : url.pathname === "/now" ? 403 : 200;
      const res = Object.assign(Readable.from([Buffer.from(html)]), {
        statusCode,
        headers: { "content-type": "text/html", location: "/updates?token=private" },
      });
      respond(res);
      return res;
    },
  );
  const { report } = await runBlueprint("competitor-monitor", { trigger: "dashboard" });
  const checks = sourceChecks(report.id).get(0)!;
  assert.equal(savedReport(report.id)?.run.trigger, "dashboard");
  // X is never requested: x.com only serves a JavaScript shell.
  assert.equal(get.mock.callCount(), 3);
  const changelog = checks.find((c) => c.site === "linear.app/changelog")!;
  assert.deepEqual(
    changelog.requests?.map((r) => [r.method, r.url, r.status]),
    [
      ["GET", "https://linear.app/changelog", 301],
      ["GET", "https://linear.app/updates", 200],
    ],
  );
  assert.equal(changelog.requests?.[1].bytes, Buffer.byteLength(html));
  assert.equal(changelog.outcomes[0].extracted, 2);
  assert.equal(changelog.outcomes[0].skipped?.outside, 1);
  assert.equal(changelog.outcomes[0].items.length, 1);
  assert.doesNotMatch(JSON.stringify(checks), /token=|<article>/);
  assert.match(checks.find((c) => c.site.endsWith("/now"))!.requests![0].error!, /403/);
  const profile = checks.find((c) => c.site === "x.com/karrisaarinen")!;
  assert.equal(profile.reader, "unavailable");
  assert.deepEqual(profile.requests, []);
  assert.match(profile.outcomes[0].unavailable!, /JavaScript or a paid API/);
  assert.equal(report.companies[0].sources.at(-1)!.unavailable?.reason, "x_requires_javascript");
});

test("trace distinguishes a failed connection from an unreadable 200 response", async (t) => {
  temporaryDatabase(t);
  t.mock.method(https, "get", (url: URL, _options: unknown, respond: (value: unknown) => void) => {
    if (url.pathname === "/now") throw new Error("Private connection details");
    const res = Object.assign(Readable.from([Buffer.from("<html></html>")]), {
      statusCode: 200,
      headers: { "content-type": "text/html" },
    });
    respond(res);
    return res;
  });
  const { report } = await runBlueprint("competitor-monitor");
  const checks = sourceChecks(report.id).get(0)!;
  const success = checks.find((c) => c.site.endsWith("/changelog"))!;
  assert.equal(success.requests?.[0].status, 200);
  assert.equal(success.requests?.[0].error, undefined);
  assert.match(success.outcomes[0].error!, /No readable updates/);
  const failure = checks.find((c) => c.site.endsWith("/now"))!;
  assert.equal(failure.requests?.[0].status, undefined);
  assert.match(failure.requests![0].error!, /unavailable/);
  assert.doesNotMatch(JSON.stringify(checks), /Private connection/);
});

test("shared pages have one check with separate company outcomes", async (t) => {
  temporaryDatabase(t, sharedNews);
  const { report } = await runBlueprint("competitor-monitor", {
    read: async () => page(recent("Edra raises a new round")),
  });
  const shared = sourceChecks(report.id)
    .get(0)!
    .filter((c) => c.site === "dealroom.co/news");
  assert.equal(shared.length, 1);
  assert.deepEqual(
    shared[0].outcomes.map((o) => [o.company, o.extracted]),
    [
      ["Future Secure AI", 0],
      ["Edra", 1],
    ],
  );
  const allItems = sourceChecks(report.id)
    .get(0)!
    .flatMap((c) => c.outcomes.flatMap((o) => o.items));
  assert.equal(allItems.length, summary(report).count);
});

test("each run calls read_watchlist once before HTTP and picks up artifact edits without a restart", async (t) => {
  temporaryDatabase(t, [{ ...linear, feeds: [] }]);
  const tool = t.mock.method(readWatchlist, "execute");
  const sites: string[] = [];
  const read = async (site: string) => {
    const [run] = runs();
    assert.equal(run.steps[0].tools?.[0].name, "read_watchlist");
    sites.push(site);
    return page(recent("Shared workspace update"));
  };
  const { report: first } = await runBlueprint("competitor-monitor", { trigger: "dashboard", read });
  assert.deepEqual(sites.sort(), ["linear.app/changelog", "linear.app/now"]);
  assert.equal(tool.mock.callCount(), 1);
  const call = savedReport(first.id)!.run.steps[0].tools![0];
  assert.equal(call.artifact, "artifacts/watchlist.json");
  assert.deepEqual(call.result, { companies: 1, pages: 2, feeds: 0, profiles: 2 });
  assert.ok(call.finishedAt >= call.startedAt);
  assert.ok(
    sourceChecks(first.id)
      .get(0)!
      .every((c) => c.startedAt! >= call.finishedAt),
  );

  sites.length = 0;
  writeFileSync(watchlistArtifact, JSON.stringify([{ name: "New company", pages: ["example.org/news"] }]));
  const { report: second } = await runBlueprint("competitor-monitor", { read });
  assert.equal(tool.mock.callCount(), 2);
  assert.deepEqual(sites, ["example.org/news"]);
  assert.equal(second.companies[0].name, "New company");
  assert.deepEqual(savedReport(first.id)?.run.input?.companies, ["Linear"]);
  assert.deepEqual(savedReport(second.id)?.run.input?.companies, ["New company"]);
});

test("missing, invalid or empty watchlists fail the tool call before any HTTP request", async (t) => {
  temporaryDatabase(t);
  const read = t.mock.fn(async () => page(recent("Should not be fetched")));
  for (const invalid of [
    null,
    "{",
    "[]",
    '[{"name":"No sources"}]',
    '[{"name":"Local","pages":["localhost"]}]',
    JSON.stringify([linear, linear]),
  ]) {
    if (invalid === null) rmSync(watchlistArtifact);
    else writeFileSync(watchlistArtifact, invalid);
    await assert.rejects(runBlueprint("competitor-monitor", { read }), WatchlistError);
    const [failed] = runs();
    assert.match(failed.error!, /artifacts\/watchlist.json/);
    assert.equal(failed.steps[0].tools?.length, 1);
    assert.equal(failed.steps[0].tools![0].error, failed.error);
    assert.equal(failed.steps[0].tools![0].result, undefined);
    assert.equal(sourceChecks(failed.id).size, 0);
  }
  assert.equal(read.mock.callCount(), 0);
  assert.deepEqual(reports(), []);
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

function mockReleasePages(t: TestContext) {
  const html = page(recent("New search filters")).html;
  return t.mock.method(https, "get", (_url: URL, _options: unknown, respond: (value: unknown) => void) => {
    const res = Object.assign(Readable.from([Buffer.from(html)]), {
      statusCode: 200,
      headers: { "content-type": "text/html" },
    });
    respond(res);
    return res;
  });
}

test("the subagent can preview findings while only Molly publishes a blueprint report", async (t) => {
  temporaryDatabase(t);
  const requests = mockReleasePages(t);
  const ctx = {} as ToolContext;
  const preview = await scanSourcesTool.execute({}, ctx);
  assert.ok(Array.isArray(preview));
  assert.equal(preview[0].sources[0].items[0].title, "New search filters");
  assert.equal(requests.mock.callCount(), linear.pages.length);
  assert.deepEqual(runs(), []);
  assert.deepEqual(reports(), []);

  const saved = await generateReportTool.execute({}, ctx);
  assert.ok("reportId" in saved);
  assert.equal(requests.mock.callCount(), 2 * linear.pages.length);
  assert.equal(runs().length, 1);
  assert.equal(reports().length, 1);
  const [run] = runs();
  assert.equal(run.id, saved.reportId);
  assert.deepEqual(run.trigger, { tool: "generate_report" });
  assert.deepEqual(
    run.steps.map((step) => step.agent),
    ["competitor_monitor"],
  );
  assert.equal(run.steps[0].tools?.[0].name, "read_watchlist");
  assert.equal(savedReport(run.id)?.markdown, saved.report);
  assert.match(saved.report, /New search filters/);
});

test("Eve's scheduled handler reads the artifact and saves one report with a scheduled trace", async (t) => {
  temporaryDatabase(t);
  mockReleasePages(t);
  const { plan } = blueprint("competitor-monitor");
  await scheduledBlueprint(plan.name, plan.schedule!).run();
  const history = runs();
  assert.equal(history.length, 1);
  const [run] = history;
  assert.equal(run.trigger, "scheduled");
  assert.equal(run.blueprint, "competitor-monitor");
  assert.equal(run.steps[0].tools?.[0].name, "read_watchlist");
  assert.equal(run.result?.count, 1);
  assert.equal(run.result?.window?.start, run.at - 86_400_000);
  assert.equal(sourceChecks(run.id).get(0)?.length, 2);
  assert.match(savedReport(run.id)!.markdown, /New search filters/);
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

test("one timer runs both agents in order and saves a single trace and final report", async (t) => {
  temporaryDatabase(t);
  const { plan } = blueprint("competitor-monitor");
  const calls: string[] = [];
  t.mock.method(subagents.competitor_monitor, "run", async () => {
    calls.push("competitor_monitor");
    return [{ name: "Linear", own: false, sources: [] }];
  });
  subagents.review = {
    options: optionsSchema,
    run: async ({ previous }) => {
      calls.push("review");
      assert.equal(previous[0].name, "Linear");
      return previous;
    },
  };
  t.after(() => {
    delete subagents.review;
  });
  const second = {
    ...plan,
    name: "review-updates",
    schedule: { daily: "15:30", timezone: "UTC" },
    steps: [...plan.steps, { agent: "review", task: "Review the findings", options: {} }],
  };
  const timer = scheduledBlueprint(second.name, second.schedule);
  await withCatalog([plan, second], async () => {
    await timer.run();
    assert.deepEqual(calls, ["competitor_monitor", "review"]);
    const history = runs();
    assert.equal(history.length, 1);
    const [run] = history;
    assert.equal(run.trigger, "scheduled");
    assert.equal(run.blueprint, second.name);
    assert.deepEqual(
      run.steps.map((step) => step.agent),
      calls,
    );
    assert.equal(reports().length, 1);
    assert.match(savedReport(run.id)!.markdown, /competitor_monitor → review/);
  });

  // The old deployment cannot run a moved, disabled or deleted schedule.
  await withCatalog([{ ...second, schedule: plan.schedule }], () => timer.run());
  await withCatalog([{ ...second, schedule: undefined }], () => timer.run());
  await withCatalog([plan], () => timer.run());
  assert.equal(runs().length, 1);
  assert.deepEqual(calls, ["competitor_monitor", "review"]);
});

test("one announcement on a changelog, a blog and in the press is one event", async () => {
  const company = {
    name: "Acme",
    domain: "acme.com",
    own: false,
    x: [],
    pages: ["acme.com/changelog", "acme.com/press"],
  };
  const announcement = (href: string, title: string) =>
    `<article><time datetime="${new Date(Date.now() - 3_600_000).toISOString()}"></time><h2><a href="${href}">${title}</a></h2></article>`;
  const [found] = await scanWatchlist([company], {
    read: async (site) =>
      page(
        site.endsWith("/press")
          ? announcement("/press/acme", "External sharing is here")
          : announcement("/changelog/acme", "Introducing external sharing"),
      ),
  });
  const items = found.sources.flatMap((source) => source.items);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Introducing external sharing");
  assert.match(items[0].id!, /^sig_[0-9a-f]{24}$/);
  assert.match(items[0].event!, /^evt_[0-9a-f]{16}$/);
  assert.equal(summary({ companies: [found], id: "example", at: 0, version: 1 }).count, 1);
});

test("two runs over unchanged pages produce the same signal IDs", async (t) => {
  temporaryDatabase(t, [
    { name: "Acme", domain: "acme.com", own: false, x: [], pages: ["acme.com/changelog"] },
  ]);
  const read = async () => page(recent("New team controls") + recent("Workspace settings"));
  const first = await generateReport(read);
  const second = await generateReport(read);
  const ids = (report: typeof first) => report.companies[0].sources[0].items.map((item) => item.id);
  assert.equal(ids(first).length, 2);
  assert.deepEqual(ids(second), ids(first));
  assert.equal(second.companies[0].sources[0].items.every((item) => !item.changed), true);
  assert.equal(first.companies[0].domain, "acme.com");
});

test("a rewritten pricing page registers as a change even without a new item", async (t) => {
  temporaryDatabase(t, [
    { name: "Acme", domain: "acme.com", own: false, x: [], pages: ["acme.com/pricing"] },
  ]);
  const pricing = (extra: string) =>
    page("<h2>Pro plan</h2><p>$42/month for every seat</p>" + extra);
  const first = await generateReport(async () => pricing(""));
  const baseline = first.companies[0].sources[0];
  assert.equal(baseline.content?.changed, false);
  assert.equal(baseline.content?.diff, undefined);
  // Prices carry no publication date, so before content diffing they were dropped.
  assert.deepEqual(baseline.items, []);

  const volume = "Teams above five hundred seats can request custom volume pricing.";
  const rewritten = await generateReport(async () => pricing("<h2>Volume pricing</h2><p>" + volume + "</p>"));
  const source = rewritten.companies[0].sources[0];
  assert.equal(source.content?.changed, true);
  assert.deepEqual(source.content?.diff?.added, [volume]);
  assert.deepEqual(
    source.items.map((item) => item.title),
    [volume],
  );
  assert.equal(summary(rewritten).count, 1);
  assert.match(markdown(rewritten), /Teams above five hundred seats/);

  // The same rewrite seen again is not a second change.
  const repeated = await generateReport(async () => pricing("<h2>Volume pricing</h2><p>" + volume + "</p>"));
  assert.equal(repeated.companies[0].sources[0].content?.changed, false);
  assert.equal(repeated.companies[0].sources[0].items.length, 0);
  assert.equal(summary(repeated).count, 0);
});
