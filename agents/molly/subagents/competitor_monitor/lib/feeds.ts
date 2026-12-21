import { z } from "zod";
import type { Observation } from "./extract";

// A feed is one line in the watchlist: the provider, then the token that names a
// job board, repository, package or filer. The expansion to a URL lives here so
// only the allow-listed providers in web.ts are ever reachable.
export const feedKinds = ["greenhouse", "lever", "ashby", "github", "npm", "pypi", "edgar"] as const;
export type FeedKind = (typeof feedKinds)[number];

const shapes: Record<FeedKind, RegExp> = {
  greenhouse: /^[a-z0-9][a-z0-9-]*$/i,
  lever: /^[a-z0-9][a-z0-9-]*$/i,
  ashby: /^[a-z0-9][a-z0-9-]*$/i,
  github: /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9._-]+)?$/i,
  npm: /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i,
  pypi: /^[a-z0-9][a-z0-9._-]*$/i,
  edgar: /^\d{1,10}$/,
};

export const feedSchema = z
  .string()
  .trim()
  .refine(
    (feed) => {
      try {
        feedTarget(feed);
        return true;
      } catch {
        return false;
      }
    },
    "Use provider:target, for example github:linear/linear.",
  );

export type FeedTarget = { kind: FeedKind; target: string; site: string; url: string };

export function feedTarget(feed: string): FeedTarget {
  const [, kind, target = ""] = feed.trim().match(/^([a-z]+):(\S+)$/) ?? [];
  if (!feedKinds.includes(kind as FeedKind)) {
    throw new Error("Unknown feed provider: " + feed);
  }
  const key = kind as FeedKind;
  if (!shapes[key].test(target)) throw new Error("Unsupported feed target: " + feed);
  const [owner, name] = target.split("/");
  const url =
    key === "greenhouse"
      ? `https://boards-api.greenhouse.io/v1/boards/${target}/jobs?content=true`
      : key === "lever"
        ? `https://api.lever.co/v0/postings/${target}?mode=json`
        : key === "ashby"
          ? `https://api.ashbyhq.com/posting-api/job-board/${target}`
          : key === "github"
            ? name
              ? `https://api.github.com/repos/${owner}/${name}/releases?per_page=20`
              : `https://api.github.com/orgs/${target}/events?per_page=30`
            : key === "npm"
              ? `https://registry.npmjs.org/${target}`
              : key === "pypi"
                ? `https://pypi.org/pypi/${target}/json`
                : `https://data.sec.gov/submissions/CIK${target.padStart(10, "0")}.json`;
  return { kind: key, target, site: url.replace(/^https:\/\//, "").replace(/\?.*$/, ""), url };
}

type Row = Record<string, unknown>;
const list = (value: unknown) => (Array.isArray(value) ? (value as Row[]) : []);
const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
const text = (value: unknown) => (typeof value === "string" ? value : undefined);
const record = (value: unknown) => (typeof value === "object" && value !== null ? (value as Row) : {});
const time = (value: unknown) =>
  typeof value === "number" ? new Date(value).toISOString() : text(value);

const events = new Set(["ReleaseEvent", "CreateEvent", "PublicEvent"]);
const filings = new Set(["8-K", "10-K", "10-Q", "20-F", "6-K", "S-1", "424B4", "DEF 14A"]);

// Each provider answers with a different shape. Everything becomes the same
// observation: a title, an evidence URL and a publication time.
export function observations(feed: FeedTarget, json: unknown): Observation[] {
  const found: Observation[] = [];
  const add = (title: string | undefined, url: string | undefined, date: unknown) => {
    if (title && url) found.push({ title, url, date: time(date) });
  };
  switch (feed.kind) {
    case "greenhouse":
      for (const job of list(record(json).jobs))
        add(text(job.title), text(job.absolute_url), text(job.updated_at) ?? text(job.first_published));
      break;
    case "lever":
      for (const job of list(json))
        add(text(job.text), text(job.hostedUrl), time(job.createdAt));
      break;
    case "ashby":
      for (const job of list(record(json).jobs))
        add(text(job.title), text(job.jobUrl) ?? text(job.applyUrl), text(job.publishedAt));
      break;
    case "github":
      for (const release of list(json))
        add(
          text(release.name) ?? text(release.tag_name),
          text(release.html_url),
          text(release.published_at) ?? text(release.created_at),
        );
      for (const event of list(json)) {
        if (!events.has(text(event.type) ?? "")) continue;
        const repo = text(record(event.repo).name);
        add(
          (text(event.type) ?? "").replace("Event", "") + (repo ? " · " + repo : ""),
          repo ? "https://github.com/" + repo : undefined,
          text(event.created_at),
        );
      }
      break;
    case "npm": {
      const latest = text(record(record(json)["dist-tags"]).latest);
      if (latest)
        add(
          text(record(json).name) + " " + latest,
          `https://www.npmjs.com/package/${feed.target}/v/${latest}`,
          record(record(json).time)[latest],
        );
      break;
    }
    case "pypi": {
      const info = record(record(json).info);
      const version = text(info.version);
      const published = record(list(record(record(json).releases)[version ?? ""])[0]).upload_time_iso_8601;
      if (version)
        add(
          text(info.name) + " " + version,
          `https://pypi.org/project/${feed.target}/${version}/`,
          published,
        );
      break;
    }
    case "edgar": {
      const cik = Number(text(record(json).cik) ?? feed.target);
      const recent = record(record(record(json).filings).recent);
      const forms = strings(recent.form);
      const dates = strings(recent.filingDate);
      const accessions = strings(recent.accessionNumber);
      const documents = strings(recent.primaryDocument);
      for (const [index, form] of forms.entries()) {
        if (!filings.has(form)) continue;
        const accession = accessions[index] ?? "";
        const document = documents[index] ?? "";
        if (!accession || !document) continue;
        add(
          form + " filed",
          `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replaceAll("-", "")}/${document}`,
          dates[index],
        );
        if (found.length >= 25) break;
      }
      break;
    }
  }
  return found;
}
