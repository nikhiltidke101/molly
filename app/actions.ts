"use server";

import { requireOwner } from "@/lib/owner";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { runBlueprint } from "@/agents/molly/run";
import { ArtifactError } from "@/agents/molly/artifacts";

export async function startBlueprint(blueprint: string) {
  await requireOwner();
  let id;
  try {
    id = (await runBlueprint(blueprint, { trigger: "dashboard" })).report.id;
  } catch (error) {
    revalidatePath("/", "layout");
    return error instanceof ArtifactError
      ? error.message
      : "Could not generate the report. See Runs for details.";
  }
  revalidatePath("/", "layout");
  redirect("/reports/" + id);
}
