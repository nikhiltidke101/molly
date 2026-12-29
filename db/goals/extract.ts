import { z } from "zod";
import { csvRows, jsonLocator } from "../../lib/store/passages";
import type { StoreItem } from "../../lib/store";
import { normalize, type Evidence, type GoalSpec } from "./model";

type Row = Record<string, unknown>;
type RecordFields = { values: Row; locate: (field: string) => string };
export type Candidate = {
  citation: Evidence;
  field: string;
  value: number;
  end?: string;
  missing: string[];
};

function* fields(item: Pick<StoreItem, "text" | "format">): Generator<RecordFields> {
  if (item.format === "csv") {
    for (const row of csvRows(item)) yield { values: row.values, locate: () => row.locator };
  } else if (item.format === "json") {
    function* visit(data: unknown, path: string[]): Generator<RecordFields> {
      if (data === null || typeof data !== "object") return;
      if (!Array.isArray(data)) {
        yield { values: data as Row, locate: field => jsonLocator([...path, field]) };
      }
      for (const [key, nested] of Object.entries(data)) yield* visit(nested, [...path, key]);
    }
    yield* visit(JSON.parse(item.text), []);
  }
}

function number(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value.trim())) return;
  const parsed = Number(value.replaceAll(",", ""));
  if (Number.isFinite(parsed)) return parsed;
}

// Extract exact fields only. An owner can supply missing context, never override a mismatch.
export function candidates(
  goal: GoalSpec,
  item: Pick<StoreItem, "text" | "format" | "versionId">,
) {
  const result: Candidate[] = [];
  for (const { values, locate } of fields(item)) {
    const row = new Map(Object.entries(values).map(([k, v]) => [normalize(k), v]));
    const missing: string[] = [];
    function matches(key: string, value: string) {
      const actual = row.get(key);
      if (actual == null || actual === "") {
        if (value) missing.push(key);
        return true;
      }
      return normalize(String(actual)) === normalize(value);
    }
    const subject = ["subject", "primary", "keyword", "query", "page", "url"].filter(k => row.has(k));
    if (subject.length && !subject.some(k => normalize(String(row.get(k))) === normalize(goal.primary))) continue;
    if (subject.length !== 1) missing.push("subject");
    if (!matches("source", goal.source) || !matches("filters", goal.filters)) continue;
    const metric = row.get("metric");
    if (metric && normalize(String(metric)) !== normalize(goal.metric)) continue;
    const end = row.get("end") ?? row.get("date") ?? row.get("enddate");
    const start = row.get("start") ?? row.get("startdate");
    if (end && !z.iso.date().safeParse(end).success) continue;
    if (start && (!end || !z.iso.date().safeParse(start).success ||
      1 + (Date.parse(String(end)) - Date.parse(String(start))) / 86400000 !== goal.windowDays)) continue;
    const days = row.get("windowdays") ?? row.get("window_days") ?? row.get("days");
    if (days != null && number(days) !== goal.windowDays) continue;
    if (!start && days == null) missing.push("window");
    const relevant = Object.keys(values).filter(k =>
      normalize(k) === normalize(goal.metric) || (metric && normalize(k) === "value"));
    for (const field of relevant) {
      const value = number(values[field]);
      if (value === undefined) continue;
      result.push({ citation: { versionId: item.versionId, locator: locate(field) }, field, value,
        end: end ? String(end) : undefined, missing });
    }
  }
  return result;
}

export { fields, number as numericValue };
