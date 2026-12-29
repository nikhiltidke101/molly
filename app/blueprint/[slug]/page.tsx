import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, ChevronRight, CodeXml, History, Workflow } from "lucide-react";
import { blueprints, type Blueprint as Plan } from "@/agents/molly/blueprints";
import { runs, sourceChecks, type Run } from "@/db/runs";
import {
  knowledge,
  readAttached,
  type Entry,
} from "@/agents/molly/subagents/competitor_monitor/tools/read_artifact";
import { RunBlueprint } from "../../controls";
import { blueprintName, dateTime, duration, runUrl, watchlistSummary } from "../../format";
import { RunHistory } from "./runs";
import { Schedule } from "./schedule";
import { WorkflowView } from "./workflow";
import { matchesPlan, workflowNodes } from "./workflow-model";

export const metadata = { title: "Blueprint" };

export default async function Blueprint({ params, searchParams }: PageProps<"/blueprint/[slug]">) {
  const [{ slug }, { tab, run }] = await Promise.all([params, searchParams, io()]);
  const blueprint = blueprints().find(({ plan }) => plan.name === slug);
  if (!blueprint) notFound();
  const history = runs().filter((item) => item.blueprint === slug);
  const showRuns = tab === "runs";
  const selected = typeof run === "string" ? run : undefined;
  const selectedRun = selected && history.find((item) => item.id === selected);
  const graphRun = selectedRun && matchesPlan(blueprint.plan, selectedRun) ? selectedRun.id : undefined;
  const detailsUrl = "/blueprint/" + slug + (graphRun ? "?run=" + graphRun : "");
  const { schedule, steps } = blueprint.plan;
  const showSchedule = schedule && tab === "schedule";
  return (
    <>
      <Link className="back" href="/blueprint">
        <ArrowLeft /> Blueprints
      </Link>
      <div className="row heading detail-heading">
        <h1>{blueprintName(slug)}</h1>
        <RunBlueprint blueprint={blueprint.plan.name} />
      </div>
      <nav className="tabs" aria-label="Blueprint">
        <Link aria-current={!showRuns && !showSchedule ? "page" : undefined} href={detailsUrl}>
          <Workflow /> Details
        </Link>
        <Link aria-current={showRuns ? "page" : undefined} href={runUrl(slug, graphRun)}>
          <History /> Runs <span className="count">{history.length}</span>
        </Link>
        {schedule && (
          <Link
            aria-current={showSchedule ? "page" : undefined}
            href={"/blueprint/" + slug + "?tab=schedule"}
          >
            <CalendarClock /> Schedule
          </Link>
        )}
      </nav>
      {showRuns ? (
        <RunHistory history={history} selected={selected} />
      ) : showSchedule ? (
        <Schedule
          schedule={schedule}
          steps={steps}
          last={history.find((item) => item.trigger === "scheduled")}
        />
      ) : (
        <Details {...blueprint} history={history} selected={selected} />
      )}
    </>
  );
}

function Details({
  plan,
  yaml,
  history,
  selected,
}: {
  plan: Plan;
  yaml: string;
  history: Run[];
  selected?: string;
}) {
  const compatible = history.filter((run) => matchesPlan(plan, run));
  const current = selected ? compatible.find((run) => run.id === selected) : compatible[0];
  if (selected && selected !== "plan" && !current) notFound();

  const nodes = workflowNodes(plan, current, current && sourceChecks(current.id));
  return (
    <>
      <WorkflowView
        slug={plan.name}
        nodes={nodes}
        agentDetails={
          plan.steps.some((step) => step.agent === "competitor_monitor")
            ? { competitor_monitor: <WatchlistPreview /> }
            : {}
        }
        options={compatible.map((run, index) => ({
          id: run.id,
          label: (index === 0 ? "Latest run" : "Run " + run.id.slice(0, 8)) + " · " + dateTime(run.at),
        }))}
        current={
          current && {
            id: current.id,
            status: current.error
              ? "Failed"
              : !current.result
                ? "Running"
                : current.result.checked < current.result.total
                  ? "Partial"
                  : "Completed",
            elapsed: current.finishedAt ? duration(current.finishedAt - current.at) : undefined,
            href: runUrl(plan.name, current.id),
          }
        }
      />
      <div className="blueprint-notes">
        <div className="blueprint-meta">
          <code>
            {plan.name} · v{plan.version}
          </code>
          <details>
            <summary>
              <CodeXml /> View YAML
            </summary>
            <pre>{yaml}</pre>
          </details>
        </div>
        {plan.steps.map((step, index) => (
          <p key={index}>{step.task}</p>
        ))}
      </div>
    </>
  );
}

function WatchlistPreview() {
  let watchlist;
  let errorMessage;
  try {
    const data = readAttached({ path: knowledge[0] });
    if (Array.isArray(data)) watchlist = data as Entry[];
    else errorMessage = "Expected a list in the attached JSON.";
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : "Cannot load the watchlist.";
  }
  const counts = watchlist && {
    companies: watchlist.length,
    pages: watchlist.flatMap((c) => c.sources?.web ?? []).length,
    profiles: watchlist.flatMap((c) => c.sources?.x ?? []).length,
  };
  return (
    <details className="agent-watchlist">
      <summary>
        <ChevronRight aria-hidden="true" />
        Current watchlist
        {counts && <small>{watchlistSummary(counts)}</small>}
      </summary>
      <code>{knowledge[0]}</code>
      {errorMessage && (
        <p className="panel watchlist-error trace-error" role="alert">
          {errorMessage}
        </p>
      )}
      {watchlist && (
        <div className="panel watchlist">
          {watchlist.map((c) => (
            <article key={c.name}>
              <strong>
                {c.name} {c.own && "· Own moves"}
              </strong>
              <div>
                {c.sources?.web?.map((site) => (
                  <a
                    key={site}
                    href={/^https?:\/\//.test(site) ? site : "https://" + site}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {site}
                  </a>
                ))}
              </div>
              <div>
                {c.sources?.x?.map((x) => (
                  <a href={"https://x.com/" + x} target="_blank" rel="noreferrer" key={x}>
                    @{x}
                  </a>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </details>
  );
}
