import { cache } from "react";
import { randomUUID } from "node:crypto";
import { io } from "next/cache";
import Link from "next/link";
import {
  ArrowUpRight,
  ChartNoAxesCombined,
  Clock3,
  History,
  ListChecks,
  Search,
  Target,
  Telescope,
} from "lucide-react";
import { blueprint, nextRun, scheduleLabel } from "@/agents/molly/blueprints";
import { requireOwner } from "@/lib/owner";
import { catalog } from "@/lib/catalog";
import { recentJobs } from "@/lib/jobs";
import { MollyFace } from "../workspace";
import { dateTime } from "../format";
import { start } from "./actions";
import { Refresh, RunButton } from "./refresh";
import s from "./agents.module.css";

export const metadata = { title: "Agents" };
const requestTime = cache(Date.now);
const icons = {
  competitor_monitor: Target,
  seo_research: Search,
  content_strategist: ListChecks,
  seo_monitor: ChartNoAxesCombined,
  competitor_research: Telescope,
};
export default async function Agents({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; q?: string }>;
}) {
  await io();
  await requireOwner();
  const { view, q } = await searchParams;
  const jobs = await recentJobs();
  const history = view === "history",
    scheduled = view === "scheduled";
  const query = typeof q === "string" ? q.toLowerCase() : "";
  const filtered = catalog.filter(
    (a) => (!scheduled || a.blueprint) && [a.title, a.description].join(" ").toLowerCase().includes(query),
  );
  const on =
    process.env.VERCEL === "1" &&
    process.env.VERCEL_ENV === "production" &&
    process.env.MOLLY_SCHEDULER === "production";
  return (
    <div className={s.page}>
      <div className={s.heading}>
        <div>
          <h1>Agents</h1>
          <p>Research your market and turn findings into work you can track.</p>
        </div>
        <div className={s.nav}>
          <Link
            aria-current={history ? "page" : undefined}
            href={history ? "/agents" : "/agents?view=history"}
          >
            <History />
            Run history
          </Link>
          <Link
            aria-current={scheduled ? "page" : undefined}
            href={scheduled ? "/agents" : "/agents?view=scheduled"}
          >
            <Clock3 />
            Scheduled
          </Link>
        </div>
      </div>
      {jobs.some((j) => j.status === "running" || j.status === "queued") && <Refresh />}
      {history ? (
        <>
          <h2>Run history</h2>
          {!jobs.length && <p>Start a specialist to see its tool calls and report here.</p>}
          {jobs.map((j) => (
            <Link key={j.id} href={"/agents/runs/" + j.id} className={s.row}>
              <div>
                <strong>{j.title ?? catalog.find((a) => a.id === j.request.agent)?.title}</strong>
                <small>
                  {j.trigger} · {dateTime(j.at)}
                </small>
              </div>
              <span data-status={j.status}>{j.status}</span>
              <ArrowUpRight />
            </Link>
          ))}
        </>
      ) : (
        <>
          {!scheduled && (
            <Link className={s.lead} href="/chat">
              <MollyFace size={49} />
              <div>
                <small>Orchestrator</small>
                <h2>Molly</h2>
                <p>Ask about progress, choose a specialist or review a proposed next step.</p>
              </div>
              <b>
                Open chat <ArrowUpRight />
              </b>
            </Link>
          )}
          <div className={s.sub}>
            <h2>{scheduled ? "Scheduled agents" : "Specialists"}</h2>
            <form>
              {scheduled && <input type="hidden" name="view" value="scheduled" />}
              <Search />
              <input
                type="search"
                name="q"
                aria-label="Search agents"
                defaultValue={q}
                placeholder="Search agents"
              />
            </form>
          </div>
          <div className={s.grid}>
            {filtered.map((agent) => {
              const Icon = icons[agent.id];
              const last = jobs.find((j) => j.request.agent === agent.id);
              const schedule = agent.blueprint ? blueprint(agent.blueprint).plan.schedule : undefined;
              return (
                <section key={agent.id} data-agent={agent.id}>
                  <div className={s.top}>
                    <i>
                      <Icon />
                    </i>
                    <small>{agent.group}</small>
                  </div>
                  <h2>{agent.title}</h2>
                  <p>{agent.description}</p>
                  <div className={s.meta}>
                    <Clock3 />
                    {schedule ? scheduleLabel(schedule) : "On demand"}
                  </div>
                  {schedule && (
                    <small>
                      {on
                        ? "Next · " + dateTime(nextRun(schedule, requestTime()), schedule.timezone)
                        : "Schedule paused"}
                    </small>
                  )}
                  <form action={start} className={s.run}>
                    <input type="hidden" name="token" value={randomUUID()} />
                    <input type="hidden" name="agent" value={agent.id} />
                    {agent.topic && (
                      <input
                        type="text"
                        name="topic"
                        aria-label={agent.topic}
                        placeholder={agent.topic}
                        required
                        maxLength={500}
                      />
                    )}
                    <RunButton />
                    {last && (
                      <Link href={"/agents/runs/" + last.id}>
                        Last run · {last.status} <ArrowUpRight />
                      </Link>
                    )}
                  </form>
                </section>
              );
            })}
          </div>
          {!filtered.length && <Link href="/agents">No matches. Show all agents</Link>}
        </>
      )}
      <div className={s.legacy}>
        <Link href="/blueprint">Blueprints</Link>
        <Link href="/reports">Reports</Link>
      </div>
    </div>
  );
}
