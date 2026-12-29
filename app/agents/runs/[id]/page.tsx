import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, AlertCircle, LoaderCircle, FileText } from "lucide-react";
import { requireOwner } from "@/lib/owner";
import { checksFor, jobById } from "@/lib/jobs";
import { definition } from "@/lib/catalog";
import { dateTime, duration } from "@/app/format";
import { SourceChecks } from "@/app/blueprint/[slug]/source-checks";
import { Refresh } from "../../refresh";
import { Output } from "../../output";
import s from "../../agents.module.css";

export default async function Trace({ params }: { params: Promise<{ id: string }> }) {
  await requireOwner();
  const { id } = await params;
  const [job, checks] = await Promise.all([jobById(id), checksFor(id)]);
  if (!job) notFound();
  const busy = !job.endedAt;
  return (
    <div className={s.page}>
      <Link href="/agents?view=history">
        <ArrowLeft /> Run history
      </Link>
      {busy && <Refresh />}
      <div className={s.heading}>
        <div>
          <h1>{definition(job.request.agent).title}</h1>
          <p>
            {dateTime(job.at)} · {job.trigger} · {job.status}
            {job.endedAt && " · " + duration(job.endedAt - job.at)}
          </p>
        </div>
        {job.reportId && (
          <a href="#output">
            <FileText /> Report
          </a>
        )}
      </div>
      {job.request.topic && <p>{job.request.topic}</p>}
      <h2>Run trace</h2>
      <small>Run {id}</small>
      {job.events.map((event, i) => (
        <div className={s.row} key={i}>
          {event.error ? <AlertCircle /> : <CheckCircle2 />}
          <div>
            <strong>{event.name}</strong>
            <p>{event.detail}</p>
            {event.error && <p role="alert">{event.error}</p>}
          </div>
          <small>
            {new Date(event.at).toISOString().slice(11, 19)} UTC{" "}
            {event.duration !== undefined && " · " + duration(event.duration)}
          </small>
        </div>
      ))}
      {busy && (
        <div className={s.row}>
          <LoaderCircle className="spin" /> {job.status === "queued" ? "Starting…" : "Working…"}
        </div>
      )}
      {job.error && <p role="alert">{job.error}</p>}
      {checks.length > 0 && <SourceChecks checks={checks} period="Last 24 hours" />}
      {job.reportId && (
        <section id="output">
          <Output id={job.reportId} />
        </section>
      )}
    </div>
  );
}
