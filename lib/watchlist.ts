import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { feedSchema } from "../agents/molly/subagents/competitor_monitor/lib/feeds";
import { publicUrl } from "../agents/molly/subagents/competitor_monitor/lib/web";
import { projectRoot } from "./paths";

export const watchlistArtifact = "artifacts/watchlist.json";
export class WatchlistError extends Error {}

const page = z
  .string()
  .trim()
  .refine((site) => {
    if (site.includes("://") || /[?#\\]/.test(site)) return false;
    try {
      publicUrl(site);
      return true;
    } catch {
      return false;
    }
  }, "Use a public site and path without a URL scheme, query or fragment.");

// Every signal carries the company's own domain so identity never depends on the
// site the item was found on.
const domain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^(?!-)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/,
    "Use the company's bare domain, for example example.com.",
  );

const company = z
  .strictObject({
    name: z.string().trim().min(1),
    domain: domain.optional(),
    own: z.boolean().optional(),
    pages: z.array(page).default([]),
    feeds: z.array(feedSchema).default([]),
    x: z.array(z.string().trim().regex(/^\w+$/, "Use an X handle without @.")).default([]),
  })
  .refine(
    (c) => c.pages.length + c.feeds.length + c.x.length > 0,
    "Add at least one page, feed or X handle.",
  );

const schema = z
  .array(company)
  .min(1, "Add at least one company.")
  .refine(
    (list) => new Set(list.map((c) => c.name.toLowerCase())).size === list.length,
    "Company names must be unique.",
  );

export type Watchlist = z.infer<typeof schema>;

// Hand-written entries and older artifacts may omit the defaulted arrays.
export type WatchlistInput = {
  name: string;
  domain?: string;
  own?: boolean;
  pages?: string[];
  feeds?: string[];
  x?: string[];
}[];

export function loadWatchlist(): Watchlist {
  let contents: string;
  try {
    contents = readFileSync(join(projectRoot(), watchlistArtifact), "utf8");
  } catch {
    throw new WatchlistError("Cannot read " + watchlistArtifact + ". Check that the file exists.");
  }
  let data: unknown;
  try {
    data = JSON.parse(contents);
  } catch {
    throw new WatchlistError(watchlistArtifact + " contains invalid JSON.");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue.path.length ? " at " + issue.path.join(".") : "";
    throw new WatchlistError("Invalid " + watchlistArtifact + field + ". " + issue.message);
  }
  return parsed.data;
}

// Older artifacts predate the explicit domain; the first page's host is the seed.
export function companyDomain(entry: Watchlist[number]) {
  if (entry.domain) return entry.domain;
  const [page] = entry.pages;
  if (page) return page.split("/")[0].toLowerCase().replace(/^www\./, "");
  return "x.com/" + (entry.x[0] ?? "").toLowerCase();
}

export function watchlistCounts(entries: Watchlist) {
  return {
    companies: entries.length,
    pages: new Set(entries.flatMap((c) => c.pages)).size,
    feeds: new Set(entries.flatMap((c) => c.feeds)).size,
    profiles: new Set(entries.flatMap((c) => c.x)).size,
  };
}
