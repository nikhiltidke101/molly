export type ReportWindow = { start: number; end: number };

export function reportWindow(end = Date.now(), hours = 24): ReportWindow {
  return { start: end - hours * 3_600_000, end };
}

// A week is enough to recover from a laptop that slept through a weekend
// without making the first run after a long absence scan a whole year.
export const maxCatchUpHours = 168;

// The window always reaches back the normal lookback. When the last successful
// run is older than that, it starts there instead, so a missed day is caught up.
export function catchUpWindow(
  lastSuccessEnd: number | undefined,
  end = Date.now(),
  hours = 24,
  maxHours = maxCatchUpHours,
): ReportWindow {
  const lookback = reportWindow(end, hours);
  if (!lastSuccessEnd || !Number.isFinite(lastSuccessEnd)) return lookback;
  const earliest = end - maxHours * 3_600_000;
  const start = Math.min(lookback.start, Math.max(lastSuccessEnd, earliest));
  return start < lookback.start ? { start, end } : lookback;
}

export function windowLabel(window: ReportWindow) {
  const hours = (window.end - window.start) / 3_600_000;
  return "Last " + Math.ceil(hours) + " hours";
}

// Identity is optional so reports written before Phase 0 stay readable.
export type Item = {
  title: string;
  url: string;
  date?: string;
  changed: boolean;
  id?: string;
  event?: string;
  hash?: string;
  at?: number;
};
// Some sources cannot be read at all, and saying so is more honest than an error.
export type Unavailable = { reason: string; note: string };
// Older snapshots may include a page diff.
export type ContentChange = {
  hash: string;
  words: number;
  text: string;
  changed: boolean;
  diff?: { added: string[]; removed: string[] };
};
export type Source = {
  site: string;
  error?: string;
  startedAt?: number;
  durationMs?: number;
  baseline: boolean;
  skipped?: { undated: number; outside: number; unrelated: number };
  unavailable?: Unavailable;
  content?: ContentChange;
  items: Item[];
};
export type Company = { name: string; own: boolean; domain?: string; sources: Source[] };
export type Report = {
  title?: string;
  window?: ReportWindow;
  id: string;
  at: number;
  version: number;
  agents?: string[];
  companies: Company[];
};

export const reportTitle = "Competitor signal report";

// Reports created before time windows only included changes since the previous scan.
export function signals(source: Source, window?: ReportWindow) {
  return window ? source.items : source.items.filter((item) => item.changed);
}

export function summary(report: Report) {
  const sources = report.companies.flatMap((c) => c.sources);
  const sites = new Set(sources.map((s) => s.site));
  const read = new Set(sources.filter((s) => !s.error && !s.unavailable).map((s) => s.site));
  const unavailable = new Set(sources.filter((s) => s.unavailable && !s.error).map((s) => s.site));
  return {
    id: report.id,
    title: report.title ?? reportTitle,
    window: report.window,
    at: report.at,
    companies: report.companies.length,
    checked: read.size,
    unavailable: unavailable.size,
    total: sites.size,
    count: sources.reduce((n, s) => n + signals(s, report.window).length, 0),
    baseline: sources.every((s) => s.baseline || s.error || s.unavailable),
  };
}
