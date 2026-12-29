import { randomUUID } from "node:crypto";
import { deleteText, getText, putText, read, update } from "../db/workspace";
import type { EvidenceRef } from "./contracts";
import { passages, StoreInputError } from "./store/passages";

export { csvRows, jsonLocator, passages, StoreInputError, type Passage } from "./store/passages";

export type Citation = EvidenceRef;
export type StoreItem = {
  id: string;
  versionId: string;
  version: number;
  name: string;
  kind: "report" | "document" | "reply";
  format: "md" | "csv" | "json";
  text: string;
  at: number;
  agent?: string;
  runId?: string;
  citations?: Citation[];
  sources?: { url: string; text: string; at: number }[];
};

export type StoreSummary = Omit<StoreItem, "text" | "sources" | "citations"> & { count: number };
type Entry = StoreSummary & { blob: string };
type SaveItem = Omit<StoreItem, "id" | "versionId" | "version" | "at"> & { key?: string };

// The single-owner index only stores metadata. Keep the actual files and captured
// evidence in private immutable objects. Newest versions are first in commit order.
async function catalog() {
  return (await read<Entry[]>("store", "versions")) ?? [];
}

function latest(entries: Entry[]) {
  const seen = new Set<string>();
  return entries.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function summary(entry: Entry): StoreSummary {
  const { id, name, versionId, version, kind, format, at, agent, runId, count } = entry;
  return { id, name, versionId, version, kind, format, at, agent, runId, count };
}

async function load(entry: Entry): Promise<StoreItem> {
  const body = JSON.parse(await getText(entry.blob));
  return { ...summary(entry), ...body };
}

export async function listSummaries() {
  return latest(await catalog()).map(summary);
}

export async function listItems() {
  return Promise.all(latest(await catalog()).map(load));
}

export async function history(id: string) {
  return (await catalog()).filter((entry) => entry.id === id).map(summary);
}

export async function readVersion(versionId: string) {
  const entry = (await catalog()).find((entry) => entry.versionId === versionId);
  if (entry) return load(entry);
}

export async function resolveCitation({ versionId, locator }: Citation) {
  const item = await readVersion(versionId);
  if (!item) return;
  const passage = passages(item).find((passage) => passage.locator === locator);
  if (passage) return { item, passage };
}

async function validateEvidence(item: SaveItem, self: Set<string>) {
  for (const source of item.sources ?? []) {
    const url = URL.parse(source.url);
    if (!url || !["http:", "https:"].includes(url.protocol) || !source.text.trim() || !Number.isFinite(source.at)) {
      throw new StoreInputError("Missing public source, passage or retrieval time.");
    }
  }
  const byVersion = new Map<string, Set<string>>();
  if (item.key) byVersion.set(item.key, self);
  for (const { versionId, locator } of item.citations ?? []) {
    if (!byVersion.has(versionId)) {
      const source = await readVersion(versionId);
      if (source) byVersion.set(versionId, new Set(passages(source).map((p) => p.locator)));
    }
    if (!byVersion.get(versionId)?.has(locator)) {
      throw new StoreInputError("A citation does not match the specified file version and location.");
    }
  }
}

export async function saveItem(input: SaveItem): Promise<StoreItem> {
  const { kind, format, key, text, sources, citations, agent, runId } = input;
  const name = input.name.trim().normalize("NFC");
  if (!name || !text.trim() || text.includes("\0")) throw new StoreInputError("Choose a nonempty text file.");
  if (key !== undefined) {
    if (!/^[\w.:-]{1,160}$/.test(key) || key === "." || key === "..") throw new StoreInputError("Invalid item key.");
    const saved = await readVersion(key);
    if (saved) return saved;
  }

  const blocks = passages(input);
  if (!blocks.length) throw new StoreInputError("This file has no passages, data rows or fields to read.");
  await validateEvidence(input, new Set(blocks.map((p) => p.locator)));

  const blob = randomUUID();
  const versionId = key ?? blob;
  const body = { text, sources, citations };
  const encoded=JSON.stringify(body);
  await putText(blob,encoded);
  // A timed-out DB commit may already have succeeded. Clean up only if we
  // know this object has never been offered to the index transaction.
  try {
    if (await getText(blob) !== encoded) throw new Error("Private file verification failed.");
  } catch (error) {
    await deleteText(blob).catch(() => {});
    throw error;
  }
  // Advance the version and expose the new object in one transaction, only
  // after the write succeeds. Concurrent retries always reuse the winning ID.
  const index = await update<Entry[]>("store", "versions", (entries = []) => {
    if (entries.some((entry) => entry.versionId === versionId)) return entries;
    const previous = kind === "document"
      ? entries.find((entry) => entry.kind === "document" && entry.name === name)
      : undefined;
    return [{
      id: previous?.id ?? versionId, version: (previous?.version ?? 0) + 1,
      versionId, name, kind, format, agent, runId, blob, at: Date.now(), count: blocks.length,
    }, ...entries];
  });
  const saved = index.find((entry) => entry.versionId === versionId)!;
  if (saved.blob !== blob) {
    await deleteText(blob);
    return load(saved);
  }
  return { ...summary(saved), ...body };
}

export async function searchStore(
  query: string,
  { versionIds, limit = 12 }: { versionIds?: string[]; limit?: number } = {},
): Promise<(Citation & { name: string; text: string })[]> {
  const index = await catalog();
  // An explicitly empty selection must never expand to the whole Store.
  const selected = versionIds ? index.filter((entry) => versionIds.includes(entry.versionId)) : latest(index);
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu))].slice(0, 32);
  const hits = [];
  for (const entry of selected) {
    const item = await load(entry);
    for (const passage of passages(item)) {
      const { locator, text } = passage;
      const context = [item.name, passage.section?.slice(0, 256), passage.source?.url, text].join(" ").toLowerCase();
      const score = terms.filter((term) => context.includes(term)).length;
      if (score || !terms.length) hits.push({ score, hit: { versionId: entry.versionId, locator, name: item.name, text } });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, Math.max(0, limit)).map(({ hit }) => hit);
}
