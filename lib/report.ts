import { timestamp, windowLabel, type ReportWindow } from "./window";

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
// Changelog, docs and pricing pages are compared as text, not only as items.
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
    title: reportTitle,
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

function escape(text: string) {
  return text.replace(/[\[\]\\<>`*_]/g, "\\$&");
}
export function markdown(report: Report) {
  const stats = summary(report);
  const lines = [
    "# " + stats.title,
    "",
    new Date(report.at).toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      dateStyle: "long",
      timeStyle: "short",
    }) +
      " IST · " +
      (report.agents ?? ["competitor_monitor"]).join(" → ") +
      " v" +
      report.version,
    "",
    `${stats.count} ${stats.count === 1 ? "signal" : "signals"} · ${stats.companies} ${stats.companies === 1 ? "company" : "companies"} · ${stats.checked}/${stats.total} sources read`,
    "",
    report.window
      ? `**${windowLabel(report.window)}** · ${timestamp(report.window.start)} to ${timestamp(report.window.end)}`
      : "First observations establish a baseline. Later scans show new or changed items from the last readable snapshot. Observation time is not publication time.",
  ];
  if (report.window) {
    lines.push(
      "",
      "Only dated releases and updates in this window are shown. Date-only entries use the start of the day in IST.",
    );
    if (!stats.count)
      lines.push(
        "",
        stats.checked
          ? "No releases or updates could be confirmed in this window."
          : "No sources could be read.",
      );
    if (stats.checked < stats.total)
      lines.push("", "Some sources were unavailable. See the run trace for details.");
  }
  // One line for a whole class of dead sources instead of one error per profile.
  const unread = report.companies.flatMap((c) => c.sources).filter((s) => s.unavailable && !s.error);
  if (unread.length)
    lines.push(
      "",
      `${unread.length} ${unread.length === 1 ? "profile is" : "profiles are"} not read. ${unread[0].unavailable!.note}`,
    );
  for (const company of report.companies) {
    if (report.window && !company.sources.some((source) => source.items.length)) continue;
    lines.push("", "## " + (company.own ? "Own moves · " : "") + company.name, "");
    for (const source of company.sources) {
      if (source.unavailable) continue;
      const changes = signals(source, report.window);
      if (report.window && !changes.length) continue;
      const label = "[" + escape(source.site) + "](https://" + source.site + ")";
      if (!changes.length) {
        lines.push(
          "- " +
            label +
            " — " +
            (source.error ?? (source.items.length ? "No distinct changes" : "No matching mentions")),
        );
      }
      for (const item of changes) {
        const url = item.url.replaceAll("(", "%28").replaceAll(")", "%29");
        lines.push(
          `- [${escape(item.title)}](${url}) · ${label}${item.date ? " · " + escape(item.date) : ""}${!report.window && !stats.baseline && source.baseline ? " · First observation" : ""}`,
        );
      }
    }
  }
  return lines.join("\n") + "\n";
}
