import assert from "node:assert/strict";
import test from "node:test";
import { runBlueprint } from "../agents/molly/run";
import { fixture, read, write } from "./model";
import type { SourceCheck } from "../agents/molly/trace";

const article = {
  company: "Glean",
  title: "Enterprise search",
  url: "https://glean.com/search",
  date: "2026-12-28T03:00:00Z",
};
const old = { ...article, title: "Old release", url: "https://glean.com/old", date: "2026-12-27T03:30:00Z" };
const html = [old, article]
  .map(
    ({ title, url, date }) =>
      '<article><time datetime="' +
      date +
      '">News</time><h2><a href="' +
      url +
      '">' +
      title +
      "</a></h2></article>",
  )
  .join("");

test("a verified finding links to the exact captured passage and the report explains missing coverage", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-28T03:30:00Z") });
  let checks: SourceCheck[] = [];
  const { report, markdown } = await runBlueprint("competitor-monitor", {
    model: fixture(
      read,
      ["fetch_web", { urls: ["glean.com/blog", "docs.glean.com/release-notes"] }],
      write("Unverified claims", [article, article]),
    ),
    read: async (site) => {
      if (site.startsWith("docs.")) throw new Error("Timed out");
      return { url: "https://" + site, html };
    },
    async onRun(_, snapshot) {
      checks = snapshot;
    },
  });
  assert.match(markdown, /1 of \d+ watchlist pages read · 1 failed/);
  assert.doesNotMatch(markdown, /Unverified|Old release/);
  const items = report.companies.flatMap((company) => company.sources.flatMap((s) => s.items));
  assert.equal(items.length, 1);
  assert.equal(items[0].at, Date.parse(article.date));
  const evidence = checks.find((check) => check.site === "glean.com/blog")!.evidence!;
  assert.equal(evidence.url, "https://glean.com/blog");
  assert.ok(evidence.text.includes(items[0].passage!));
  assert.match(items[0].passage!, /Enterprise search/);
  assert.doesNotMatch(items[0].passage!, /Old release/);
});

test("reject outdated, undated, future or fabricated findings and dates borrowed from adjacent articles", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-28T03:30:00Z") });
  for (const bad of [
    old,
    { ...article, date: null },
    { ...article, date: "2026-12-29" },
    { ...article, title: "Unknown release" },
    { ...article, url: "https://example.com/fake" },
    { ...old, date: article.date },
  ]) {
    let checks: SourceCheck[] = [];
    await assert.rejects(
      runBlueprint("competitor-monitor", {
        model: fixture(
          read,
          ["fetch_web", { urls: ["glean.com/blog"] }],
          write("Draft", [article, bad]),
          "Stopped",
        ),
        read: async (site) => ({ url: "https://" + site, html }),
        async onRun(_, snapshot) {
          checks = snapshot;
        },
      }),
      /24 hours|Invalid evidence/,
    );
    assert.deepEqual(checks[0].outcomes[0].items, []);
  }
});
