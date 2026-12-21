import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import https, { type RequestOptions } from "node:https";
import { Readable } from "node:stream";
import type { PageReader } from "../agents/molly/lib/subagents";
import { feedTarget, observations } from "../agents/molly/subagents/competitor_monitor/lib/feeds";
import { scanWatchlist } from "../agents/molly/subagents/competitor_monitor/lib/monitor";
import { PageError, providerFor, readJson, readPage } from "../agents/molly/subagents/competitor_monitor/lib/web";
import { summary } from "../lib/report";

const recent = (offsetMs = 3_600_000) => new Date(Date.now() - offsetMs).toISOString();

function responder(
  t: TestContext,
  status: number,
  headers: Record<string, string>,
  body = "",
  seen?: { headers?: Record<string, string> },
) {
  return t.mock.method(https, "get", (url: URL, options: RequestOptions, respond: (value: unknown) => void) => {
    if (seen) seen.headers = options.headers as Record<string, string>;
    const res = Object.assign(Readable.from([Buffer.from(body)]), { statusCode: status, headers });
    respond(res);
    return res;
  });
}

test("JSON and custom headers only reach allow-listed provider endpoints", async (t) => {
  const get = t.mock.method(https, "get", () => {
    throw new Error("no request may leave the process");
  });
  for (const input of [
    "https://example.com/data.json",
    "https://api.github.com/repos/linear/linear/issues",
    "http://api.github.com/repos/linear/linear/releases",
    "https://api.github.com.evil.example/repos/linear/linear/releases",
    "https://data.sec.gov/submissions/CIK123.json",
  ])
    await assert.rejects(readJson(input), /allow-list/, input);
  // An explicit port is refused before the allow-list is even consulted.
  await assert.rejects(readJson("https://api.github.com:8443/repos/linear/linear/releases"), /public/);
  assert.equal(get.mock.callCount(), 0);
  assert.ok(providerFor(new URL("https://api.github.com/repos/linear/linear/releases")));
  assert.ok(providerFor(new URL("https://boards-api.greenhouse.io/v1/boards/acme/jobs")));
  assert.equal(providerFor(new URL("https://boards-api.greenhouse.io/v1/boards/acme/applications")), undefined);

  // HTML pages keep their public-host checks without any allow-list.
  await assert.rejects(readPage("http://127.0.0.1/notes.html"), PageError);
  assert.equal(get.mock.callCount(), 0);
});

test("a provider request sends its allow-listed headers and refuses to leave the list", async (t) => {
  const seen: { headers?: Record<string, string> } = {};
  responder(t, 200, { "content-type": "application/json; charset=utf-8" }, JSON.stringify([]), seen);
  assert.deepEqual(await readJson("https://api.github.com/repos/linear/linear/releases?per_page=20"), {
    url: "https://api.github.com/repos/linear/linear/releases?per_page=20",
    json: [],
  });
  assert.equal(seen.headers?.Accept, "application/vnd.github+json");
  assert.match(seen.headers?.["User-Agent"] ?? "", /Molly/);

  t.mock.restoreAll();
  responder(
    t,
    302,
    { "content-type": "text/html", location: "https://example.com/elsewhere" },
  );
  await assert.rejects(
    readJson("https://api.github.com/repos/linear/linear/releases"),
    /Refusing to follow a redirect away from the allow-listed provider/,
  );
});

test("feeds expand to allow-listed endpoints and become observations", () => {
  assert.equal(
    feedTarget("github:linear/linear").url,
    "https://api.github.com/repos/linear/linear/releases?per_page=20",
  );
  assert.equal(feedTarget("github:linear/linear").site, "api.github.com/repos/linear/linear/releases");
  assert.equal(feedTarget("github:openai").url, "https://api.github.com/orgs/openai/events?per_page=30");
  assert.equal(
    feedTarget("greenhouse:acme").url,
    "https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true",
  );
  assert.equal(feedTarget("lever:acme").url, "https://api.lever.co/v0/postings/acme?mode=json");
  assert.equal(feedTarget("ashby:acme").url, "https://api.ashbyhq.com/posting-api/job-board/acme");
  assert.equal(feedTarget("npm:@linear/sdk").url, "https://registry.npmjs.org/@linear/sdk");
  assert.equal(feedTarget("pypi:anthropic").url, "https://pypi.org/pypi/anthropic/json");
  assert.equal(feedTarget("edgar:320193").url, "https://data.sec.gov/submissions/CIK0000320193.json");
  for (const invalid of ["github:", "ssh:linear", "github:../../etc", "lev:acme"])
    assert.throws(() => feedTarget(invalid));

  const releases = observations(feedTarget("github:linear/linear"), [
    { name: "v2.1.0", html_url: "https://github.com/linear/linear/releases/v2.1.0", published_at: recent() },
  ]);
  assert.deepEqual(
    releases.map((item) => [item.title, item.url]),
    [["v2.1.0", "https://github.com/linear/linear/releases/v2.1.0"]],
  );

  const jobs = observations(feedTarget("greenhouse:acme"), {
    jobs: [{ title: "Founding GTM engineer", absolute_url: "https://boards.greenhouse.io/acme/1", updated_at: recent() }],
  });
  assert.deepEqual(jobs.map((job) => job.title), ["Founding GTM engineer"]);

  const filings = observations(feedTarget("edgar:320193"), {
    cik: "320193",
    filings: {
      recent: {
        form: ["8-K", "SD"],
        filingDate: ["2026-12-19", "2026-12-18"],
        accessionNumber: ["0000320193-26-000001", "0000320193-26-000002"],
        primaryDocument: ["aapl-20261219.htm", "aapl-sd.htm"],
      },
    },
  });
  assert.deepEqual(filings.map((filing) => filing.title), ["8-K filed"]);
  assert.equal(
    filings[0].url,
    "https://www.sec.gov/Archives/edgar/data/320193/000032019326000001/aapl-20261219.htm",
  );
});

test("feed sources are scanned through the same seam as pages", async () => {
  const read: PageReader = async (site) => {
    assert.equal(site, "api.github.com/repos/linear/linear/releases");
    return {
      url: "https://api.github.com/repos/linear/linear/releases",
      json: [{ name: "v2.1.0", html_url: "https://github.com/linear/linear/releases/v2.1.0", published_at: recent() }],
    };
  };
  const [company] = await scanWatchlist(
    [{ name: "Linear", domain: "linear.app", feeds: ["github:linear/linear"], pages: [] }],
    { read },
  );
  const source = company.sources[0];
  assert.equal(source.site, "api.github.com/repos/linear/linear/releases");
  assert.deepEqual(source.items.map((item) => item.title), ["v2.1.0"]);
  assert.match(source.items[0].id!, /^sig_/);
});

test("X profiles are reported as unavailable instead of failing every run", async () => {
  const read: PageReader = async () => {
    throw new Error("X must never be fetched");
  };
  const [company] = await scanWatchlist(
    [{ name: "Linear", domain: "linear.app", pages: ["linear.app/changelog"], x: ["linear", "karrisaarinen"] }],
    { read },
  );
  const profiles = company.sources.filter((source) => source.site.startsWith("x.com/"));
  assert.equal(profiles.length, 2);
  assert.deepEqual(
    profiles.map((source) => [source.unavailable?.reason, source.error]),
    [
      ["x_requires_javascript", undefined],
      ["x_requires_javascript", undefined],
    ],
  );
  assert.deepEqual(profiles[0].items, []);
  const totals = summary({ companies: [company], id: "example", at: 0, version: 1 });
  assert.equal(totals.checked, 0);
  assert.equal(totals.unavailable, 2);
  assert.equal(totals.total, 3);
});
