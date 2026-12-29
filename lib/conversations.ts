import { randomUUID } from "node:crypto";
import { read, list, update } from "../db/workspace";
import { saveItem, searchStore, type Citation } from "./store";
import type { ResearchRequest } from "./contracts";

export type Turn = {
  id: string;
  question: string;
  at: number;
  files: string[];
  sources: Citation[];
  answer?: string;
  error?: string;
  saved?: string;
  steps: string[];
  ended?: number;
  offer?: ResearchRequest;
  decision?: "approved" | "declined";
  runId?: string;
};
export type Chat = { id: string; title: string; at: number; session?: string; turns: Turn[] };
export const conversation = (id: string) => read<Chat>("chats", id);
export const conversations = async () => (await list<Chat>("chats")).sort((a, b) => b.at - a.at);
export const pending = (turn: Turn) => !turn.ended && Date.now() - turn.at < 180_000;
export async function beginTurn(
  id: string,
  question: string,
  files: string[],
  turnId: string = randomUUID(),
) {
  return update<Chat>("chats", id, (chat) => {
    const previous = chat?.turns.at(-1);
    if (chat?.turns.some((t) => t.id === turnId)) return chat;
    if (previous && pending(previous)) throw new Error("Wait for Molly to finish the current reply.");
    const now = Date.now();
    const turn: Turn = { id: turnId, question, at: now, files, sources: [], steps: [] };
    return {
      id,
      at: now,
      title: chat?.title ?? question.slice(0, 72),
      session: chat?.session,
      turns: [...(chat?.turns ?? []), turn],
    };
  });
}

export function editTurn(id: string, turnId: string, edit: (turn: Turn, chat: Chat) => void) {
  return update<Chat>("chats", id, (chat) => {
    const turn = chat?.turns.find((t) => t.id === turnId);
    if (!turn || !chat) throw new Error("Conversation no longer available.");
    edit(turn, chat);
    return chat;
  });
}

type Answer = { text: string; session?: string; offer?: ResearchRequest };
export type Respond = (chat: Chat, question: string, evidence: string[]) => Promise<Answer>;

export async function reply(id: string, turnId: string, respond: Respond) {
  let claimed = false;
  const chat = await editTurn(id, turnId, (t) => {
    if (t.steps.length || t.ended) return;
    t.steps.push("Searching the Store");
    claimed = true;
  });
  if (!claimed) return;
  const turn = chat.turns.find((t) => t.id === turnId)!;
  try {
    const opts = turn.files.length ? { versionIds: turn.files } : undefined;
    let hits = await searchStore(turn.question, opts);
    if (!hits.length && opts) hits = await searchStore("", opts);
    await editTurn(id, turnId, (t) => {
      t.steps[0] = "Found " + hits.length + " matching passages";
      t.steps.push("Preparing a reply");
    });
    const evidence = hits.map(
      ({ text, name }, i) => "[" + (i + 1) + "] " + name + " · " + text.slice(0, 1800),
    );
    const answer = await respond(chat, turn.question, evidence);
    const sources: Citation[] = [];
    // Only resolve numbers from the search results for this turn. Renumber
    // them in reading order and keep exact immutable locators on explicit save.
    const used = new Map<number, number>();
    const text = answer.text.replace(/\[(\d+)\]/g, (_, raw) => {
      const index = Number(raw) - 1;
      if (!hits[index]) throw new Error("Invalid citation");
      const { versionId, locator } = hits[index];
      if (!used.has(index)) used.set(index, sources.push({ versionId, locator }));
      return "[" + used.get(index) + "]";
    });
    if (!text.trim()) throw new Error("Missing reply");
    await editTurn(id, turnId, (t, c) => {
      t.answer = text;
      t.sources = sources;
      t.ended = Date.now();
      t.offer = answer.offer;
      t.steps[1] = "Prepared reply with " + sources.length + " citations";
      if (c.turns.at(-1)?.id === turnId) c.session = answer.session;
    });
  } catch {
    await editTurn(id, turnId, (t) => {
      t.error = "Molly couldn’t verify a reply. Check the model connection or try again.";
      t.ended = Date.now();
      t.steps.push("Reply failed");
    });
  }
}

export async function saveReply(id: string, turnId: string) {
  const turn = (await conversation(id))?.turns.find((t) => t.id === turnId);
  if (!turn?.answer) throw new Error("No reply to save");
  const item = await saveItem({
    name: turn.question.slice(0, 90),
    kind: "reply",
    format: "md",
    text: turn.answer,
    agent: "Molly",
    citations: turn.sources,
    key: "reply-" + turn.id,
  });
  await editTurn(id, turnId, (t) => {
    t.saved = item.versionId;
  });
  return item;
}
