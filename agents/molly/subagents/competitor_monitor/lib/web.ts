import { lookup } from "node:dns";
import { get as httpGet, type IncomingMessage } from "node:http";
import { get as httpsGet } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";
import type { HttpRequest } from "../../../../../lib/trace";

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

// JSON and custom request headers are only ever sent to these compiled-in
// provider endpoints. Anything a person writes in the watchlist stays on the
// HTML path and keeps the public-host checks below.
type Provider = { host: string; path: RegExp; accept: string; headers?: Record<string, string> };

const providers: Provider[] = [
  { host: "boards-api.greenhouse.io", path: /^\/v1\/boards\/[^/]+\/jobs$/, accept: "application/json" },
  { host: "api.lever.co", path: /^\/v0\/postings\/[^/]+$/, accept: "application/json" },
  { host: "api.ashbyhq.com", path: /^\/posting-api\/job-board\/[^/]+$/, accept: "application/json" },
  {
    host: "api.github.com",
    path: /^\/(?:repos\/[^/]+\/[^/]+\/releases|orgs\/[^/]+\/events)$/,
    accept: "application/vnd.github+json",
    headers: { "X-GitHub-Api-Version": "2022-11-28" },
  },
  { host: "registry.npmjs.org", path: /^\/(?:@[^/]+\/)?[^/]+$/, accept: "application/json" },
  { host: "pypi.org", path: /^\/pypi\/[^/]+\/json$/, accept: "application/json" },
  {
    host: "data.sec.gov",
    path: /^\/submissions\/CIK\d{10}\.json$/,
    accept: "application/json",
    // SEC asks every client to identify itself in the User-Agent.
    headers: { "User-Agent": "Molly-CompetitorMonitor/1.0 (signal agent)" },
  },
];

export function providerFor(url: URL) {
  if (url.protocol !== "https:" || url.port || url.username || url.password) return;
  const host = url.hostname.toLowerCase();
  return providers.find((provider) => provider.host === host && provider.path.test(url.pathname));
}

function request(url: URL, signal: AbortSignal, headers: Record<string, string>) {
  const get = url.protocol === "https:" ? httpsGet : httpGet;
  return new Promise<IncomingMessage>((resolve, reject) => {
    get(url, { signal, agent: false, lookup: publicLookup, headers }, resolve).on("error", reject);
  });
}

const htmlHeaders = {
  "User-Agent": "Molly-CompetitorMonitor/1.0",
  Accept: "text/html, application/xhtml+xml",
  "Accept-Encoding": "identity",
};

type Kind = "html" | "json";

// One hardened GET: the request only leaves the process after the destination is
// a public host, and a JSON request only leaves for an allow-listed provider.
async function fetchText(input: string, kind: Kind, record?: (request: HttpRequest) => void) {
  let url = publicUrl(input);
  const provider = kind === "json" ? providerFor(url) : undefined;
  if (kind === "json" && !provider) {
    throw new PageError("This endpoint is not on the allow-list of JSON providers.");
  }
  const signal = AbortSignal.timeout(12_000);
  // A job board with full descriptions, an npm packument or a big filer's
  // submissions file is larger than any page Molly reads.
  const limit = kind === "json" ? 12_000_000 : 3_000_000;
  for (let redirects = 0; redirects <= 4; redirects++) {
    // Redirect destinations can contain signed query strings. Keep only the public path.
    const trace: HttpRequest = {
      method: "GET",
      url: url.origin + url.pathname,
      startedAt: Date.now(),
      durationMs: 0,
    };
    let response: IncomingMessage | undefined;
    try {
      response = await request(
        url,
        signal,
        provider ? { ...htmlHeaders, ...provider.headers, Accept: provider.accept } : htmlHeaders,
      );
      const { statusCode, headers } = response;
      trace.status = statusCode;
      if (statusCode && [301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
        const next = new URL(headers.location, url);
        if (provider) {
          // A provider redirect may not leave its allow-listed endpoint.
          if (providerFor(next)?.host !== provider.host) {
            throw new PageError("Refusing to follow a redirect away from the allow-listed provider.");
          }
        }
        url = publicUrl(next.href);
        continue;
      }
      if (statusCode !== 200) throw new PageError(`Site returned HTTP ${statusCode}.`);
      const contentType = headers["content-type"] ?? "";
      if (kind === "json" && !/^application\/(?:[\w.+-]+\+)?json\b/i.test(contentType)) {
        throw new PageError("This endpoint did not return JSON.");
      }
      if (kind === "html" && !/^(text\/html|application\/xhtml\+xml)\b/i.test(contentType)) {
        throw new PageError("This source did not return HTML.");
      }
      trace.bytes = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of response) {
        trace.bytes += chunk.length;
        if (trace.bytes > limit) throw new PageError(`Response exceeds the ${limit / 1_000_000} MB limit.`);
        chunks.push(chunk);
      }
      return { url: url.href, body: Buffer.concat(chunks).toString("utf8"), contentType };
    } catch (error) {
      trace.error = error instanceof PageError ? error.message : "Page unavailable or request timed out.";
      throw error;
    } finally {
      response?.destroy();
      trace.durationMs = Date.now() - trace.startedAt;
      record?.(trace);
    }
  }
  throw new PageError("Too many redirects.");
}

export async function readPage(input: string, record?: (request: HttpRequest) => void) {
  const { url, body } = await fetchText(input, "html", record);
  return { url, html: body };
}

export async function readJson(input: string, record?: (request: HttpRequest) => void) {
  const { url, body } = await fetchText(input, "json", record);
  try {
    return { url, json: JSON.parse(body) as unknown };
  } catch {
    throw new PageError("This endpoint returned invalid JSON.");
  }
}
