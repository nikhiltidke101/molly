import { defineTool } from "eve/tools";
import { z } from "zod";
import type { Session } from "../agent";
import { readAttached, knowledge, type Entry } from "./read_artifact";
import { load } from "cheerio/slim";
import { lookup } from "node:dns";
import { get as httpGet, type IncomingMessage } from "node:http";
import { get as httpsGet } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";
import type { HttpRequest } from "../../../trace";

export class PageError extends Error {}

export function publicUrl(input: string) {
  const value = input.trim();
  const url = URL.parse(value.includes("://") ? value : "https://" + value);
  if (
    !url ||
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname.includes(".") ||
    isIP(url.hostname) ||
    url.hostname.startsWith("[") ||
    /\s/.test(value) ||
    /\.(localhost|local|internal)\.?$/i.test(url.hostname)
  ) {
    throw new PageError("Use a public HTTP or HTTPS website, for example example.com/blog.");
  }
  url.hash = "";
  return url;
}

export function isPublicAddress(address: string) {
  const ip = ipaddr.parse(address);
  return ip.range() === "unicast" && (ip.kind() === "ipv4" || ip.match(ipaddr.IPv6.parse("2000::"), 3));
}

// Check the address in the socket lookup itself, including after redirects.
// No second DNS lookup or connection reuse between requests.
const publicLookup: LookupFunction = (host, options, callback) => {
  lookup(host, { all: true, order: "ipv4first" }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
      return callback(new PageError("This host does not resolve to a public website."), "", 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

export async function readPage(input: string, record: (request: HttpRequest) => void) {
  let url = publicUrl(input);
  const signal = AbortSignal.timeout(12_000);
  for (let hop = 0; hop <= 4; hop++) {
    const trace: HttpRequest = {
      method: "GET",
      url: url.origin + url.pathname,
      startedAt: Date.now(),
      durationMs: 0,
    };
    let response: IncomingMessage | undefined;
    try {
      const get = url.protocol === "https:" ? httpsGet : httpGet;
      response = await new Promise<IncomingMessage>((resolve, reject) => {
        get(
          url,
          { signal, agent: false, lookup: publicLookup, headers: { "User-Agent": "Molly/1.0" } },
          resolve,
        ).on("error", reject);
      });
      const { statusCode, headers } = response;
      trace.status = statusCode;
      if (statusCode && [301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
        url = publicUrl(new URL(headers.location, url).href);
        continue;
      }
      if (statusCode !== 200) throw new PageError("HTTP " + statusCode);
      if (!/^(text\/html|application\/xhtml\+xml)\b/i.test(headers["content-type"] ?? ""))
        throw new PageError("Expected HTML.");
      const chunks: Buffer[] = [];
      trace.bytes = 0;
      for await (const chunk of response) {
        trace.bytes += chunk.length;
        if (trace.bytes > 3_000_000) throw new PageError("Page exceeds 3 MB.");
        chunks.push(chunk);
      }
      return { url: url.href, html: Buffer.concat(chunks).toString("utf8") };
    } catch (error) {
      trace.error = error instanceof PageError ? error.message : "Page unavailable or request timed out.";
      throw new PageError(trace.error);
    } finally {
      response?.destroy();
      trace.durationMs = Date.now() - trace.startedAt;
      record(trace);
    }
  }
  throw new PageError("Too many redirects.");
}

export type Page = { site: string; companies: string[]; url?: string; text?: string; error?: string };

export function webTool(session?: Session) {
  return {
    description: "Read up to 10 public pages. Copy URLs from sources.web in the attached watchlist.",
    inputSchema: z.strictObject({ urls: z.array(z.string().min(1)).min(1).max(10) }),
    async execute({ urls }: { urls: string[] }) {
      const startedAt = Date.now();
      const entries = session ? (session.entries ?? []) : (readAttached({ path: knowledge[0] }) as Entry[]);
      const read = session?.read ?? readPage;
      let requests = 0;
      // Bare watchlist addresses and their HTTPS URLs name the same page.
      const address = (url: string) => url.replace(/^https:\/\//i, "");
      const batch = await Promise.all(
        [...new Set(urls.map(address))].map(async (site): Promise<Page> => {
          const http: HttpRequest[] = [];
          const companies = entries
            .filter((c) => c.sources?.web?.some((url) => address(url) === site))
            .map((c) => c.name);
          const page: Page = { site, companies };
          try {
            if (!companies.length) throw new PageError("Use an exact web address from the watchlist.");
            const { url, html } = await read(site, (request) => http.push(request));
            const $ = load(html);
            $("script, style, nav, footer, svg, noscript").remove();
            $("time[datetime]").each((_, el) => {
              $(el).prepend($(el).attr("datetime") + " ");
            });
            $("a[href]").each((_, el) => {
              const link = URL.parse($(el).attr("href")!, url);
              if (link && /^https?:$/.test(link.protocol)) $(el).after(" " + link.href + " ");
            });
            $("h1,h2,h3,h4,p,time,a").before(" ").after(" ");
            // Keep entries separate so an older item cannot borrow a neighboring date.
            $("article,li,tr").before("\u001e").after("\u001e");
            const text = $.root()
              .text()
              .split("\u001e")
              .map((part) => part.replace(/\s+/g, " ").trim())
              .filter(Boolean)
              .join("\n")
              .slice(0, 4500);
            if (!text) throw new PageError("Empty page.");
            page.url = url;
            page.text = text;
          } catch (error) {
            page.error = error instanceof PageError ? error.message : "Page unavailable.";
          }
          requests += http.length;
          session?.checks.push({
            tool: "fetch_web",
            site,
            requests: http,
            evidence: page.url && page.text ? { url: page.url, text: page.text } : undefined,
            startedAt,
            durationMs: Date.now() - startedAt,
            reader: http.length ? "http" : "skipped",
            outcomes: (companies.length ? companies : ["Unlisted"]).map((company) => ({
              company,
              error: page.error,
              items: [],
            })),
          });
          return page;
        }),
      );
      session?.pages.push(...batch);
      const failed = batch.filter((p) => p.error).length;
      session?.record({
        name: "fetch_web",
        startedAt,
        finishedAt: Date.now(),
        batch: { total: batch.length, read: batch.length - failed, failed, unavailable: 0, requests },
      });
      return batch;
    },
  };
}

export default defineTool(webTool());
