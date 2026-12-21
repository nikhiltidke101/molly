import { Fragment } from "react";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  FileText,
  History,
  ListChecks,
  Radio,
  Workflow,
} from "lucide-react";
import { blueprints, type Blueprint as Plan } from "@/lib/blueprint";
import { runs } from "@/lib/store";
import { loadWatchlist, watchlistArtifact, watchlistCounts, WatchlistError } from "@/lib/watchlist";
import { RunBlueprint } from "../../controls";
import { blueprintName, runUrl, watchlistSummary } from "../../format";
import { RunHistory } from "./runs";
import { Schedule } from "./schedule";

export const metadata = { title: "Blueprint" };

export default async function Blueprint({ params, searchParams }: PageProps<"/blueprint/[slug]">) {
  const [{ slug }, { tab, run }] = await Promise.all([params, searchParams, io()]);
  const blueprint = blueprints().find(({ plan }) => plan.name === slug);
  if (!blueprint) notFound();
  const history = runs().filter((item) => item.blueprint === slug);
  const showRuns = tab === "runs";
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
        <Link aria-current={!showRuns && !showSchedule ? "page" : undefined} href={"/blueprint/" + slug}>
          <Workflow /> Details
        </Link>
        <Link aria-current={showRuns ? "page" : undefined} href={runUrl(slug)}>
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
        <RunHistory history={history} selected={typeof run === "string" ? run : undefined} />
      ) : showSchedule ? (
        <Schedule
          schedule={schedule}
          steps={steps}
          last={history.find((item) => item.trigger === "scheduled")}
        />
      ) : (
        <Details {...blueprint} />
      )}
    </>
  );
}

function Details({ plan, yaml }: { plan: Plan; yaml: string }) {
  return (
    <>
      <section className="panel blueprint">
        <div className="eyebrow">
          {plan.name} · v{plan.version}
        </div>
        <div className="flow">
          <span>
            <ListChecks />
            watchlist.json
          </span>
          {plan.steps.map((step, index) => (
            <Fragment key={index}>
              <ArrowRight />
              <span className="agent">
                <Radio />
                {step.agent}
              </span>
            </Fragment>
          ))}
          <ArrowRight />
          <span>
            <FileText />
            {plan.output}
          </span>
        </div>
        {plan.steps.map((step, index) => (
          <p key={index}>{step.task}</p>
        ))}
        <details>
          <summary>View YAML</summary>
          <pre>{yaml}</pre>
        </details>
      </section>
      <WatchlistPreview />
    </>
  );
}

function WatchlistPreview() {
  let watchlist;
  try {
    watchlist = loadWatchlist();
  } catch (error) {
    if (!(error instanceof WatchlistError)) throw error;
    return (
      <p className="panel watchlist-error trace-error" role="alert">
        {error.message}
      </p>
    );
  }
  return (
    <>
      <div className="row heading artifact-heading">
        <div>
          <h2>Watchlist</h2>
          <div className="artifact-name">{watchlistArtifact}</div>
        </div>
        <small>{watchlistSummary(watchlistCounts(watchlist))}</small>
      </div>
      <div className="panel watchlist">
        {watchlist.map((c) => (
          <article key={c.name}>
            <strong>
              {c.name} {c.own && "· Own moves"}
            </strong>
            <div>
              {c.pages.map((site) => (
                <a key={site} href={"https://" + site} target="_blank" rel="noreferrer">
                  {site}
                </a>
              ))}
            </div>
            {c.feeds.length > 0 && (
              <div>
                {c.feeds.map((feed) => (
                  <code key={feed}>{feed}</code>
                ))}
              </div>
            )}
            <div>
              {c.x.map((x) => (
                <a href={"https://x.com/" + x} target="_blank" rel="noreferrer" key={x}>
                  @{x}
                </a>
              ))}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
