import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { readGoals, type GoalState } from "@/db/goals";
import { requireOwner } from "@/lib/owner";
import { ChooseGoal } from "./forms";
import s from "./goals.module.css";

export function Matches({ state }: { state: GoalState }) {
  return state.matches.map(({ key, result, recommendation }) => result.choices &&
    <ChooseGoal key={key} matchKey={key} citation={recommendation.citation} title={recommendation.play.title}
      options={state.goals.filter(g => result.choices?.includes(g.id)).map(({ id, title }) => ({ id, title }))} />);
}

export async function ReportReviews({ versionId }: { versionId: string }) {
  await requireOwner();
  const state = await readGoals();
  const matches = state.matches.filter(({ recommendation: r }) => (r.reportVersionId ?? r.citation.versionId) === versionId);
  const goals = state.goals.filter(goal => goal.citation?.versionId === versionId ||
    goal.plays.some(p => p.citation?.versionId === versionId) || matches.some(m => m.result.goalId === goal.id));
  if (!goals.length && !matches.length) return null;

  return <section className={s.card}>
    <h3>Linked goals</h3>
    <Matches state={{ goals: state.goals, matches }} />
    {goals.map(goal => {
      const plays = goal.plays.filter(p => p.citation?.versionId === versionId || matches.some(m => m.result.playId === p.id));
      return <div key={goal.id} className={s.stack}>
        <Link className={s.link} href={"/goals/" + goal.id}>{goal.title} · {goal.status} <ArrowUpRight /></Link>
        {plays.map(p => <Link key={p.id} href={"/goals/" + goal.id + "#play-" + p.id}>
          {p.title} · {p.status}{p.changes.some(c => c.status === "proposed") ? " · Changes to review" : ""}
        </Link>)}
      </div>;
    })}
  </section>;
}
