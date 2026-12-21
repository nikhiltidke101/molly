"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runBlueprint } from "@/lib/runner";
import { WatchlistError } from "@/lib/watchlist";

export async function startBlueprint(blueprint: string) {
  let id;
  try {
    id = (await runBlueprint(blueprint, { trigger: "dashboard" })).report.id;
  } catch (error) {
    console.error("Blueprint failed", error);
    revalidatePath("/", "layout");
    return error instanceof WatchlistError
      ? error.message
      : "Could not generate the report. See Runs for details.";
  }
  revalidatePath("/", "layout");
  redirect("/reports/" + id);
}
