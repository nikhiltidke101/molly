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

function request(url: URL, signal: AbortSignal) {
  const get = url.protocol === "https:" ? httpsGet : httpGet;
  return new Promise<IncomingMessage>((resolve, reject) => {
    get(
      url,
      {
        signal,
        agent: false,
        lookup: publicLookup,
        headers: {
          "User-Agent": "Molly-CompetitorMonitor/1.0",
          Accept: "text/html, application/xhtml+xml",
          "Accept-Encoding": "identity",
        },
      },
      resolve,
    ).on("error", reject);
  });
}

export async function readPage(input: string, record?: (request: HttpRequest) => void) {
  let url = publicUrl(input);
  const signal = AbortSignal.timeout(12_000);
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
      response = await request(url, signal);
      const { statusCode, headers } = response;
      trace.status = statusCode;
      if (statusCode && [301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
        url = publicUrl(new URL(headers.location, url).href);
        continue;
      }
      if (statusCode !== 200) throw new PageError(`Site returned HTTP ${statusCode}.`);
      if (!/^(text\/html|application\/xhtml\+xml)\b/i.test(headers["content-type"] ?? "")) {
        throw new PageError("This source did not return HTML.");
      }
      trace.bytes = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of response) {
        trace.bytes += chunk.length;
        if (trace.bytes > 3_000_000) throw new PageError("Page exceeds the 3 MB limit.");
        chunks.push(chunk);
      }
      return { url: url.href, html: Buffer.concat(chunks).toString("utf8") };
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
