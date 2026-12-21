import assert from "node:assert/strict";
import test from "node:test";
import {
  contentHash,
  dayBucket,
  eventKey,
  normalizeUrl,
  signalId,
  urlKey,
} from "../lib/identity";

const at = Date.parse("2026-12-21T03:30:00Z");

test("one page has one normalised URL however it was linked", () => {
  for (const variant of [
    "https://www.linear.app/changelog/?utm_source=newsletter&utm_medium=email",
    "http://linear.app/changelog#top",
    "https://linear.app/changelog",
    "https://linear.app/changelog/?ref=hn",
  ])
    assert.equal(normalizeUrl(variant), "https://linear.app/changelog");
  assert.equal(
    normalizeUrl("https://linear.app/search?b=2&a=1&utm_campaign=x"),
    "https://linear.app/search?a=1&b=2",
  );
  assert.equal(urlKey("https://linear.app/changelog"), urlKey("https://www.linear.app/changelog/"));
});

test("the same page content keeps one signal ID and a rewrite becomes a new one", () => {
  const url = "https://linear.app/changelog/issue-templates";
  const first = signalId("linear.app", url, contentHash("New issue templates"));
  const repeat = signalId("linear.app", "https://www.linear.app/changelog/issue-templates/", contentHash("New issue templates"));
  const rewritten = signalId("linear.app", url, contentHash("Issue templates, now with SLAs"));
  assert.equal(first, repeat);
  assert.notEqual(first, rewritten);
  assert.match(first, /^sig_[0-9a-f]{24}$/);
  assert.equal(contentHash("New   issue\ntemplates"), contentHash("New issue templates"));
  assert.equal(signalId("linear.app", url, contentHash("x")), signalId("linear.app", url, contentHash("x")));
});

test("one launch collapses to one event key across sources, days and relevance", () => {
  const title = "Introducing external sharing for issue templates";
  const changelog = eventKey("linear.app", title, at);
  // A press aggregator rewrites the same announcement with different words.
  const press = eventKey("linear.app", "External sharing for issue templates is here", at + 3_600_000);
  const nextDay = eventKey("linear.app", title, at + 26 * 3_600_000);
  const other = eventKey("linear.app", "Introducing project updates", at);
  const competitor = eventKey("notion.com", title, at);
  assert.equal(changelog, press);
  assert.notEqual(changelog, nextDay);
  assert.notEqual(changelog, other);
  assert.notEqual(changelog, competitor);
  assert.match(changelog, /^evt_[0-9a-f]{16}$/);
  // Prices are the content of a pricing signal, so they stay in the event key.
  assert.notEqual(
    eventKey("usepylon.com", "Pro · $42/month", at),
    eventKey("usepylon.com", "Pro · $52/month", at),
  );
  // The same release reported by GitHub and by the package registry is one event.
  assert.equal(eventKey("openai.com", "v7.80.0", at), eventKey("openai.com", "openai 7.80.0", at));
  assert.notEqual(eventKey("openai.com", "v7.80.0", at), eventKey("openai.com", "v7.79.0", at));
  assert.equal(dayBucket(at), dayBucket(at + 3_600_000));
  assert.notEqual(dayBucket(at), dayBucket(at + 26 * 3_600_000));
});
