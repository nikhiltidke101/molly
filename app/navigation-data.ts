import { conversations } from "@/lib/conversations";
import { listSummaries } from "@/lib/store";
import { requireOwner } from "@/lib/owner";

export type NavData = {
  chats: { id: string; title: string; at: number }[];
  counts: Partial<Record<"Store" | "Agents" | "Goals", number>>;
};
export async function navigationData(): Promise<NavData> {
  await requireOwner();
  const [history, files] = await Promise.all([conversations(), listSummaries()]);
  return { chats: history.map(({ id, title, at }) => ({ id, title, at })), counts: { Store: files.length } };
}
