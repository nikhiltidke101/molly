"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/owner";
import { passages, readVersion, saveItem, StoreInputError } from "@/lib/store";

export async function upload(form: FormData) {
  await requireOwner();
  const file = form.get("file");
  if (!(file instanceof File)) return { error: "Choose a file first." };
  const format = file.name.split(".").pop()?.toLowerCase();
  if (!file.name.includes(".") || (format !== "csv" && format !== "json" && format !== "md")) {
    return { error: "Choose a Markdown (.md), CSV or JSON file." };
  }
  if (file.size > 768 * 1024) return { error: "Choose a file up to 768 KB." };

  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return { error: "Save the file with UTF-8 encoding and upload it again." };
  }
  try {
    const item = await saveItem({ name: file.name, text, kind: "document", format });
    revalidatePath("/", "layout");
    return { name: item.name, version: item.version, versionId: item.versionId };
  } catch (error) {
    return { error: error instanceof StoreInputError ? error.message : "Upload failed. Please try again." };
  }
}

export async function showEvidence(input: unknown) {
  await requireOwner();
  const parsed = z.object({ versionId: z.string().max(256), locator: z.string() }).safeParse(input);
  if (!parsed.success) return;
  const { versionId, locator } = parsed.data;
  const item = await readVersion(versionId);
  if (!item) return;
  const entries = passages(item);
  const index = entries.findIndex((entry) => entry.locator === locator);
  if (index < 0) return;
  const { text, section, source } = entries[index];
  const adjacent = (i: number) => entries[i]?.source ? undefined : entries[i]?.text;
  return {
    name: item.name, version: item.version, text, section, source,
    before: !source ? adjacent(index - 1)?.slice(-350) : undefined,
    after: !source ? adjacent(index + 1)?.slice(0, 350) : undefined,
  };
}
