import { parse } from "csv-parse/sync";
import type { StoreItem } from "../store";

export class StoreInputError extends Error {}

export type Passage = {
  locator: string;
  text: string;
  section?: string;
  value?: string | number | boolean | null;
  source?: { url: string; at: number };
};

export function csvRows(item: Pick<StoreItem, "text">) {
  let rows: string[][];
  try {
    rows = parse(item.text, { bom: true, skip_empty_lines: true });
  } catch {
    throw new StoreInputError("Check the CSV quotes and make sure every row has the same number of columns.");
  }
  const headers = rows.shift()?.map((field) => field.trim());
  if (!headers?.length || headers.includes("") || new Set(headers).size !== headers.length) {
    throw new StoreInputError("Give each CSV column a unique, nonempty name.");
  }
  // A very long column name is repeated in every cited row.
  if (headers.join().length * rows.length > 12_000_000 || headers.length > 512) {
    throw new StoreInputError("Split this CSV into smaller tables or shorten the column names.");
  }
  // Use logical row numbers. A quoted newline is part of its cell.
  return rows.map((row, i) => ({
    locator: "csv:" + (i + 2),
    values: Object.fromEntries(headers.map((key, j) => [key, row[j]])) as Record<string, string>,
  }));
}

// JSON Pointer distinguishes literal key separators and nested properties.
export function jsonLocator(path: (string | number)[]) {
  return "json:" + path.map((key) => "/" + String(key).replaceAll("~", "~0").replaceAll("/", "~1")).join("");
}

function jsonFields(text: string): Passage[] {
  const fields: Passage[] = [];
  let pathSize = 0;
  function visit(value: unknown, path: string[]) {
    if (path.length > 64) throw new StoreInputError("JSON nesting exceeds 64 levels.");
    if (value !== null && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) visit(child, [...path, key]);
    } else {
      const locator = jsonLocator(path);
      pathSize += locator.length;
      if (pathSize > 12_000_000 || locator.length > 2048) {
        throw new StoreInputError("Shorten the JSON field paths or split this file.");
      }
      if (typeof value === "number" && !Number.isFinite(value)) {
        throw new StoreInputError("A JSON number is outside the supported range.");
      }
      fields.push({
        locator,
        text: (locator.substring(5) || "(root)") + " = " + JSON.stringify(value),
        value: value as Passage["value"],
      });
    }
  }
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    throw new StoreInputError("This file contains invalid JSON. Check the commas, brackets and quotation marks.");
  }
  visit(root, []);
  return fields;
}

function markdownBlocks(text: string): Passage[] {
  const result: Passage[] = [];
  let section = "";
  let lines: string[] = [];
  let fence = "";
  function flush() {
    if (!lines.length) return;
    result.push({ text: lines.join("\n"), locator: "md:" + (result.length + 1), section });
    lines = [];
  }
  for (const line of text.split(/\r?\n/)) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fence || marker) {
      if (!fence && marker) {
        flush();
        fence = marker;
      }
      lines.push(line);
      if (lines.length > 1 && marker?.startsWith(fence) && line.trim() === marker) {
        fence = "";
        flush();
      }
      continue;
    }
    const heading = line.match(/^ {0,3}#{1,6}\s+(.+)/)?.[1];
    if (heading || !line.trim() || /^\s*(?:[-+*]|[0-9]+\.)\s+/.test(line)) flush();
    if (heading) section = heading;
    if (line.trim()) lines.push(line);
    if (heading) flush();
  }
  flush();
  return result;
}

export function passages(item: Pick<StoreItem, "format" | "text" | "sources">): Passage[] {
  if (item.format === "csv") {
    return csvRows(item).map(({ locator, values }) => ({
      locator,
      text: Object.entries(values).map(([key, cell]) => key + ": " + cell).join("\n"),
    }));
  }
  if (item.format === "json") return jsonFields(item.text);
  const blocks = markdownBlocks(item.text);
  item.sources?.forEach(({ url, text, at }, index) => {
    blocks.push({ locator: "web:" + (index + 1), text, source: { url, at } });
  });
  return blocks;
}
