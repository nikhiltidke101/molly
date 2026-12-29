import Link from "next/link";
import { ChevronRight, Plus, Target } from "lucide-react";
import { connection } from "next/server";
import { readGoals, pending, progress } from "@/db/goals";
import { requireOwner } from "@/lib/owner";
import { Matches } from "./report-reviews";
import s from "./goals.module.css";

export const metadata = { title: "Goals" };

export default async function GoalsPage() {
  await connection();
  await requireOwner();
  const state = await readGoals();
  const count = state.goals.reduce((sum, goal) => sum + pending(goal), 0) + state.matches.filter(m => m.result.choices).length;
  return <div className={s.page}>
    <div className={s.row}>
      <div><h1>Goals</h1><p>Track what you’re trying, and what changes.</p></div>
      <Link href="/goals/new" className={s.primary}><Plus /> New goal</Link>
    </div>
    {count > 0 && <div className={s.callout}>{count} {count === 1 ? "proposal" : "proposals"} to review</div>}
    <Matches state={state} />
    {!state.goals.length && <div className={s.empty}>
      <span className={s.icon}><Target /></span>
      <h2>What would you like to improve?</h2>
      <p>Choose a keyword, page or company and set a measurable target. You can also start from a report.</p>
      <Link className={s.button} href="/store">Browse reports <ChevronRight /></Link>
    </div>}
    {(["proposed", "active", "rejected"] as const).map(status => {
      const goals = state.goals.filter(g => g.status === status);
      if (!goals.length) return null;
      return <section key={status} className={s.stack}>
        <h2>{status === "proposed" ? "Proposed goals" : status === "active" ? "Active goals" : "Rejected goals"}</h2>
        {goals.map(goal => {
          const { current, met } = progress(goal);
          return <Link key={goal.id} className={s.record} href={"/goals/" + goal.id}>
            <span className={s.icon}><Target /></span>
            <span><strong>{goal.title}</strong><small>{goal.primary} · Review {goal.deadline}</small></span>
            <span>{current ?? "—"} / {goal.target}<small>{goal.metric}</small></span>
            <span className={pending(goal) ? s.pending : s.badge}>
              {pending(goal) ? pending(goal) + " to review" : met ? "Target met" : goal.status}
            </span>
            <ChevronRight />
          </Link>;
        })}
      </section>;
    })}
  </div>;
}
