import { createHash } from "node:crypto";

// Signal identity is derived only from what was observed, so two runs over the
// same page produce the same ID and a rewritten page produces a new one.
const tracking =
  /^(?:utm_|mc_|_hs|hsCtaTracking|gclid|fbclid|dclid|msclkid|ref|ref_src|source|mkt_tok|vero_id|oly_enc_id|s_cid|igshid|si)$|^(?:utm_|mc_|_hs)/i;

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function normalizeUrl(input: string, base?: string) {
  const url = URL.parse(input.trim(), base);
  if (!url) return input.trim();
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  // A redirect from http to https is the same page, not a second signal.
  url.protocol = "https:";
  url.hash = "";
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80"))
    url.port = "";
  url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  for (const key of [...url.searchParams.keys()]) {
    if (tracking.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.href;
}

// One normalised URL is one page; its content hash is one version of that page.
export function urlKey(url: string) {
  return "url_" + digest(normalizeUrl(url)).slice(0, 16);
}

export function contentHash(text: string) {
  return digest(text.replace(/\s+/g, " ").trim()).slice(0, 16);
}

export function signalId(domain: string, url: string, hash: string) {
  return "sig_" + digest([domain, normalizeUrl(url), hash].join("|")).slice(0, 24);
}

// Wording that announces a change without being the change: two sites describing
// the same launch differ mainly in these words.
const filler = new Set(
  "the and for with from that this are was were has have had will can now new just you your our its it out into about more than then also all who how why what when get got let via per use using introducing introduce introduces introduced announcing announce announces announced launching launch launches launched releasing release releases released shipping shipped ships available live generally here today".split(
    " ",
  ),
);

// Molly's reporting day, so one launch does not split over two event keys.
export function dayBucket(at: number) {
  return Math.floor((at + 19_800_000) / 86_400_000);
}

// The same announcement appears on a changelog, a blog and in the press with
// near-identical wording. Sorted significant tokens plus the reporting day
// collapse those into one event without merging unrelated news, and quantities
// such as prices stay in the key so a changed price is a different event.
export function eventKey(domain: string, title: string, at: number) {
  // A published version names its own event, whichever feed reported it: a GitHub
  // release "v7.80.0" and the package registry's "openai 7.80.0" are one launch.
  const version = title.match(/\bv?(\d+(?:\.\d+){1,3})\b/)?.[1];
  const tokens = title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token && !filler.has(token) && (token.length > 2 || /\d/.test(token)));
  const canonical =
    (version ? "version " + version : "") ||
    [...new Set(tokens)].sort().slice(0, 8).join(" ") ||
    title.toLowerCase().trim();
  return "evt_" + digest([domain, String(dayBucket(at)), canonical].join("|")).slice(0, 16);
}
