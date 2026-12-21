import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";
import type { Company, Report, Source } from "../../../../../lib/report";
import type { HttpRequest, SourceCheck, ToolCall } from "../../../../../lib/trace";
import { pageContent, textDiff } from "../../../../../lib/content";
import { contentHash, eventKey, normalizeUrl, signalId } from "../../../../../lib/identity";
import {
  companyDomain,
  watchlistArtifact,
  watchlistCounts,
  WatchlistError,
  type Watchlist,
  type WatchlistInput,
} from "../../../../../lib/watchlist";
import { reportWindow, type ReportWindow } from "../../../../../lib/window";
import { readWatchlist } from "../tools/read_watchlist";
import { recentUpdates } from "./dates";
import { channel } from "./channel";
import { extract, type Observation } from "./extract";
import { observations, feedTarget, type FeedTarget } from "./feeds";
import { PageError, readJson, readPage } from "./web";

export const optionsSchema = z.strictObject({
  signalsPerPage: z.int().min(1).max(12).default(3),
  // x.com serves a JavaScript-only shell, so X profiles are reported as
  // unavailable until a paid API or a headless browser exists.
  xSources: z.enum(["unavailable", "read"]).default("unavailable"),
});

export type PageResult = { url: string; html?: string; json?: unknown };
export type PageReader = (
  site: string,
  record?: (request: HttpRequest) => void,
) => Promise<PageResult>;

export const xUnavailable = {
  reason: "x_requires_javascript",
  note: "X posts need JavaScript or a paid API key, so this profile is not read.",
};

// A signal is identified by its page plus the hash of what that page said, so an
// unchanged item keeps its ID and a rewritten one gets a new ID on the same page.
export function compare(
  site: string,
  items: Observation[],
  previous?: Source,
  { domain = site.split("/")[0], at = Date.now() }: { domain?: string; at?: number } = {},
): Source {
  const seen = previous?.items ?? [];
  return {
    site,
    baseline: !previous,
    items: items.map((item) => {
      const hash = contentHash(item.title);
      const published = item.at ?? at;
      const prior = seen.find((old) => normalizeUrl(old.url) === normalizeUrl(item.url));
      return {
        ...item,
        changed: previous ? (prior ? (prior.hash ? prior.hash !== hash : prior.title !== item.title) : true) : true,
        id: signalId(domain, item.url, hash),
        hash,
        event: eventKey(domain, item.title, published),
      };
    }),
  };
}

type MonitorOptions = {
  history?: Report[];
  read?: PageReader;
  options?: z.input<typeof optionsSchema>;
  window?: ReportWindow;
  checks?: SourceCheck[];
  recordTool?: (call: ToolCall, companies?: string[]) => void;
};

export async function monitor(context: MonitorOptions = {}) {
  const call = { name: "read_watchlist" as const, artifact: watchlistArtifact, startedAt: Date.now() };
  let entries: Watchlist;
  try {
    entries = readWatchlist.execute();
  } catch (error) {
    context.recordTool?.({
      ...call,
      finishedAt: Date.now(),
      error: error instanceof WatchlistError ? error.message : "Could not read the watchlist.",
    });
    throw error;
  }
  context.recordTool?.(
    { ...call, finishedAt: Date.now(), result: watchlistCounts(entries) },
    entries.map((entry) => entry.name),
  );
  return scanWatchlist(entries, context);
}

export async function scanWatchlist(
  input: WatchlistInput,
  { history = [], read, options = {}, window = reportWindow(), checks }: MonitorOptions = {},
): Promise<Company[]> {
  const { signalsPerPage, xSources } = optionsSchema.parse(options);
  const selected: Watchlist = input.map((c) => ({
    ...c,
    pages: c.pages ?? [],
    feeds: c.feeds ?? [],
    x: c.x ?? [],
  }));
  const findings: Company[] = selected.map((c) => ({
    name: c.name,
    own: !!c.own,
    domain: companyDomain(c),
    sources: [],
  }));
  // The same publisher can be on multiple watchlists. Fetch it only once.
  const targets = new Map<string, Company[]>();
  const feeds = new Map<string, FeedTarget>();
  const byCompany = selected.map((c) => [
    ...new Set([
      ...c.pages,
      ...c.feeds.map((feed) => feedTarget(feed).site),
      ...c.x.map((handle) => "x.com/" + handle),
    ]),
  ]);
  for (const [index, sites] of byCompany.entries()) {
    for (const site of sites) targets.set(site, [...(targets.get(site) ?? []), findings[index]]);
  }
  for (const entry of selected) {
    for (const feed of entry.feeds) {
      const target = feedTarget(feed);
      feeds.set(target.site, target);
    }
  }
  const sites = [...targets.keys()];
  const web = sites.filter((site) => channel(site) !== "X");
  const social = sites.filter((site) => channel(site) === "X");
  // Provider feeds go through the allow-listed JSON reader; pages keep the HTML one.
  const fetchPage: PageReader =
    read ??
    ((site, record) => {
      const feed = feeds.get(site);
      return feed ? readJson(feed.url, record) : readPage(site, record);
    });
  const previousFor = (company: Company, site: string) =>
    history
      .map((r) =>
        r.companies
          .find((c) => c.name === company.name)
          ?.sources.find((s) => s.site === site && !s.error && !s.unavailable),
      )
      .find(Boolean);

  // X is a known dead end here: say so once per profile instead of retrying it
  // and reporting a fetch error forty-five times a run.
  if (xSources === "unavailable") {
    for (const site of social) {
      const startedAt = Date.now();
      const check: SourceCheck = {
        site,
        startedAt,
        durationMs: 0,
        requests: [],
        reader: "unavailable",
        outcomes: [],
      };
      checks?.push(check);
      for (const company of targets.get(site)!) {
        const previous = previousFor(company, site);
        company.sources.push({
          site,
          baseline: !previous,
          unavailable: xUnavailable,
          startedAt,
          durationMs: 0,
          items: [],
        });
        check.outcomes.push({ company: company.name, unavailable: xUnavailable.note, items: [] });
      }
    }
  }

  let rateLimited = false;
  async function scan(queue: string[]) {
    while (queue.length) {
      const site = queue.shift()!;
      const startedAt = Date.now();
      const socialSource = queue === social;
      const feed = feeds.get(site);
      const requests: HttpRequest[] = [];
      const check: SourceCheck = {
        site,
        startedAt,
        requests,
        reader: socialSource && rateLimited ? "skipped" : read ? "custom" : "http",
        outcomes: [],
      };
      checks?.push(check);
      let page: PageResult | undefined;
      let fetchError: string | undefined;
      try {
        if (check.reader === "skipped") throw new PageError("Skipped after X rate limit.");
        page = await fetchPage(site, (request) => requests.push(request));
      } catch (e) {
        fetchError = e instanceof PageError ? e.message : "Page unavailable or request timed out.";
        if (socialSource && fetchError.includes("429")) rateLimited = true;
      }
      // Changelog, docs and pricing pages are also compared as readable text.
      const kind = channel(site);
      const content =
        page?.html && (kind === "Pricing" || kind === "Product") ? pageContent(page.html) : undefined;
      for (const company of targets.get(site)!) {
        const previous = previousFor(company, site);
        let items: Observation[] = [];
        let extracted: number | undefined;
        let skipped: Source["skipped"];
        let error = fetchError;
        try {
          if (page) {
            const limit = socialSource ? Math.min(2, signalsPerPage) : signalsPerPage;
            const candidates = feed
              ? observations(feed, page.json)
              : extract(company.name, site, { url: page.url, html: page.html ?? "" });
            extracted = candidates.length;
            ({ items, skipped } = recentUpdates(candidates, window, limit, socialSource));
          }
        } catch (e) {
          error = e instanceof PageError ? e.message : "Could not read the page.";
        }
        const domain = company.domain ?? site.split("/")[0];
        const source: Source = {
          ...compare(site, items, previous, { domain, at: window.end }),
          error,
          skipped,
          startedAt,
          durationMs: Date.now() - startedAt,
        };
        let contentChange: SourceCheck["outcomes"][number]["content"];
        if (content && page) {
          const diff = previous?.content ? textDiff(previous.content.text, content.text) : undefined;
          const changed = !!previous?.content && previous.content.hash !== content.hash;
          source.content = { ...content, changed, diff };
          contentChange = { changed, added: diff?.added.length ?? 0, removed: diff?.removed.length ?? 0 };
          // A rewritten page with no new dated entry is still a change: report the
          // first added sentence as its own signal.
          if (changed && diff?.added.length && !source.items.some((item) => item.changed)) {
            const title = diff.added[0];
            const hash = contentHash(title);
            source.items.push({
              title,
              url: page.url,
              changed: true,
              hash,
              id: signalId(domain, page.url, hash),
              event: eventKey(domain, title, window.end),
            });
          }
        }
        company.sources.push(source);
        check.outcomes.push({
          company: company.name,
          error,
          extracted,
          skipped,
          content: contentChange,
          items: source.items,
        });
      }
      check.durationMs = Date.now() - startedAt;
      if (socialSource && !rateLimited && queue.length && !read) await pause(800);
    }
  }

  await Promise.all([
    ...(xSources === "read" ? [scan(social)] : []),
    ...Array.from({ length: 5 }, () => scan(web)),
  ]);
  for (const [index, company] of findings.entries()) {
    const order = byCompany[index];
    company.sources.sort((a, b) => order.indexOf(a.site) - order.indexOf(b.site));
    // One real event can surface on a changelog, a blog and in the press. The
    // event key collapses those into the first source that reported it, while
    // redirect aliases and reposts of the same page still dedupe on identity.
    const events = new Set<string>();
    for (const source of company.sources) {
      // Keep the same array in the trace and report after deduplication.
      const distinct = source.items.filter((item) => {
        const event = item.event ?? item.title.toLowerCase().replace(/[.!…]$/, "");
        if (events.has(event)) return false;
        events.add(event);
        return true;
      });
      source.items.splice(0, source.items.length, ...distinct);
    }
  }
  return findings;
}
