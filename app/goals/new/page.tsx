import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { connection } from "next/server";
import { readGoals } from "@/db/goals";
import { requireOwner } from "@/lib/owner";
import { resolveCitation } from "@/lib/store";
import { CitationButton } from "@/app/store/citation";
import { GoalForm } from "../forms";
import { ReportReviews } from "../report-reviews";
import s from "../goals.module.css";

export const metadata = { title: "New goal" };

export default async function NewGoal({ searchParams }: { searchParams: Promise<{version?: string; locator?: string}> }) {
  await connection();
  await requireOwner();
  const { version, locator } = await searchParams;
  const citation = typeof version === "string" && typeof locator === "string" ? { versionId: version, locator } : undefined;
  const source = citation && await resolveCitation(citation);
  const goals = source ? (await readGoals()).goals.filter(g => g.status === "active") : [];
  return <div className={s.page}>
    <Link href="/goals" className={s.link}><ArrowLeft /> Goals</Link>
    <h1>{source ? "Turn a finding into a play" : "New goal"}</h1>
    {(version || locator) && !source ? <p role="alert">This passage is unavailable. Choose a different passage in the Store.</p> : <>
      {source && citation && <>
        <div className={s.callout}><CitationButton citation={citation}>{source.item.name}</CitationButton>
          <p>{source.passage.text.slice(0, 500)}</p></div>
        <ReportReviews versionId={citation.versionId} />
      </>}
      <GoalForm citation={citation} options={goals.map(({ id, title }) => ({ id, title }))} />
    </>}
  </div>;
}
