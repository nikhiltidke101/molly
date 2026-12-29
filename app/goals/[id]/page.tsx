import { notFound } from "next/navigation";
import { connection } from "next/server";
import { readGoals } from "@/db/goals";
import { listSummaries } from "@/lib/store";
import { requireOwner } from "@/lib/owner";
import { Detail } from "../detail";

export default async function GoalPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  await requireOwner();
  const { id } = await params;
  const [state, store] = await Promise.all([readGoals(), listSummaries()]);
  const goal = state.goals.find(g => g.id === id);
  if (!goal) notFound();
  const files = store.filter(i => i.format === "csv" || i.format === "json")
    .map(({ versionId, name, version }) => ({ versionId, name: name + " · v" + version }));
  const reports = state.matches.filter(m => m.result.goalId === id).map(m => m.recommendation);
  return <Detail key={id} goal={goal} files={files} reports={reports} />;
}
