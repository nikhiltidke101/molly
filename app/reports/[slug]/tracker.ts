import { signals, type Report } from "../../../agents/molly/reports";

export type Finding = { company: string; title: string; url: string };

export function reportFindings(report?: Report): Finding[] {
  if (!report) return [];
  return report.companies.flatMap(({ name, sources }) =>
    sources.flatMap((source) =>
      signals(source, report.window).map(({ title, url }) => ({ company: name, title, url })),
    ),
  );
}

export const sheetHeaders = [
  "Actionable",
  "Status",
  "Owner",
  "Priority",
  "Due date",
  "Company",
  "Source",
  "Brief",
  "Molly report",
  "Outcome",
];

// Keep a paste inside one row, even when the input came from a scraped page.
function sheetCell(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  return /^[=+@"-]/.test(text) ? "'" + text : text;
}

export function proposedRow(action: string, finding: Finding | undefined, brief: string, report: string) {
  const source = finding && /^https?:\/\//i.test(finding.url) ? finding.url : "";
  return [action, "Proposed", "", "", "", finding?.company ?? "", source, brief, report, ""]
    .map(sheetCell)
    .join("\t");
}

export function googleLink(value: string, kind: "document" | "spreadsheets") {
  const url = URL.parse(value.trim());
  if (!url || url.origin !== "https://docs.google.com" || url.username || url.password) return "";
  const path = new RegExp(`^/${kind}/(?:u/\\d+/)?d/[\\w-]+(?:/|$)`);
  return path.test(url.pathname) ? url.href : "";
}
