export type NavData = {
  chats: { id: string; title: string; at: number }[];
  counts: Partial<Record<"Store"|"Agents"|"Goals", number>>;
};

export async function navigationData(): Promise<NavData> {
  return { chats: [], counts: {} };
}
