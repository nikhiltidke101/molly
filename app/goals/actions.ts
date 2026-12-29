"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { applyCommand, GoalError, readGoals, type Command } from "@/db/goals";
import { candidates } from "@/db/goals/extract";
import { requireOwner } from "@/lib/owner";
import { readVersion } from "@/lib/store";

export async function saveGoal(command: Command) {
  await requireOwner();
  try {
    const id = await applyCommand("owner", command);
    revalidatePath("/goals", "layout");
    revalidatePath("/store/[versionId]", "page");
    return { id };
  } catch (error) {
    if (error instanceof GoalError) return { error: error.message };
    if (error instanceof ZodError) return { error: error.issues[0].message };
    return { error: "Could not save your changes. Please try again." };
  }
}

export async function inspectData(goalId: string, versionId: string) {
  await requireOwner();
  const [state, item] = await Promise.all([readGoals(), readVersion(versionId)]);
  const goal = state.goals.find(g => g.id === goalId);
  return goal && item ? candidates(goal, item) : [];
}
