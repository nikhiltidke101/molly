import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isOwner } from "./session";

export async function requireOwner() {
  if(!await isOwner(await headers())) redirect("/sign-in");
}
