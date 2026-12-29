"use server";

import { cookies } from "next/headers";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { beginTurn, reply, saveReply } from "@/lib/conversations";
import { advisor } from "@/lib/advisor";
import { requireOwner } from "@/lib/owner";
import { cookieName } from "@/lib/session";

export async function ask(form: FormData) {
  await requireOwner();
  const id = z.uuid().parse(form.get("chat"));
  const turn = z.uuid().parse(form.get("turn"));
  const question = z.string().trim().min(1).max(6000).parse(form.get("message"));
  const files = z.array(z.string().min(1).max(256)).max(12).parse(form.getAll("file"));
  const token = (await cookies()).get(cookieName)?.value;
  const cookie = token ? cookieName + "=" + token : "";
  await beginTurn(id, question, files, turn);
  after(() => reply(id, turn, advisor(cookie)));
  revalidatePath("/", "layout");
  redirect("/chat/" + id);
}
export async function save(chat: string, turn: string) {
  await requireOwner();
  await saveReply(z.uuid().parse(chat), z.uuid().parse(turn));
  revalidatePath("/", "layout");
}
