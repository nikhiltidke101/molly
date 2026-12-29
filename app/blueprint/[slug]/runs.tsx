import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowUpRight,
  CalendarClock,
  CircleAlert,
  FileText,
  History,
  ListChecks,
  Radio,
  Wrench,
} from "lucide-react";
import { signals, type Report, windowLabel } from "@/agents/molly/reports";
import type { SourceCheck, ToolCall } from "@/agents/molly/trace";
import { savedReport, sourceChecks, type Run, type StepTrace } from "@/db/runs";
import { dateTime, duration, runUrl, watchlistSummary } from "../../format";
import { SourceChecks } from "./source-checks";

function ToolStatus({ call }: { call: ToolCall }) {
  if (call.error) return <span className="badge failed">Failed</span>;
  const { batch } = call;
  if (batch?.total === 0) return <span className="badge">No matching sources</span>;
  if (batch && batch.unavailable === batch.total) return <span className="badge partial">Not fetched</span>;
  if (batch?.failed) return <span className="badge partial">Source errors</span>;
  if (batch?.unavailable) return <span className="badge partial">Partial</span>;
  return <span className="badge complete">Tool call</span>;
}

function Status({ run }: { run: Run }) {
  const { result } = run;
  if (run.error) return <span className="badge failed">Failed</span>;
  if (!result) return <span className="badge">Running</span>;
  if (result.checked < result.total)
    return <span className="badge partial">{result.checked ? "Partial" : "No sources read"}</span>;
  return <span className="badge complete">Completed</span>;
}

export function RunHistory({ history, selected }: { history: Run[]; selected?: string }) {
  if (!history.length && !selected)
    return (
      <div className="panel empty">
        <History />
        <h2>No runs yet</h2>
        <p>Run the blueprint to see its first trace here.</p>
      </div>
    );
  const current = selected ? history.find((run) => run.id === selected) : history[0];
  if (!current) notFound();
  return (
    <div className="run-history">
      <aside className="panel run-list" aria-label="Run history">
        {history.map((run) => (
          <Link
            key={run.id}
            href={runUrl(run.blueprint, run.id)}
            aria-current={current.id === run.id ? "page" : undefined}
            scroll={false}
          >
            <div className="row">
              <strong>
                Run <code>{run.id.slice(0, 8)}</code>
              </strong>
              <Status run={run} />
            </div>
            <small>{dateTime(run.at)}</small>
            {run.trigger && (
              <small className="run-origin">
                {run.trigger === "scheduled" ? (
                  <>
                    <CalendarClock /> Scheduled
                  </>
                ) : run.trigger === "dashboard" ? (
                  "Manual"
                ) : run.trigger === "direct" ? (
                  "Direct run"
                ) : (
                  "Eve tool"
                )}
              </small>
            )}
          </Link>
        ))}
      </aside>
      <Trace run={current} />
    </div>
  );
}

function stepStatus(step: StepTrace, run: Run) {
  if (step.error) return step.tools?.some((call) => call.error) ? "Stopped during tool call" : step.error;
  if (step.startedAt !== undefined && step.finishedAt !== undefined) {
    const elapsed = duration(step.finishedAt - step.startedAt);
    if (step.signals === undefined) return elapsed + " · Handoff";
    return elapsed + " · " + step.signals + (step.signals === 1 ? " signal" : " signals");
  }
  if (run.result) return "Completed";
  if (run.error) return step.startedAt ? "Interrupted" : "Skipped";
  return step.startedAt ? "Running" : "Waiting";
}

// Snapshots from before request tracing only describe the final source outcomes.
function legacyChecks(report: Report) {
  const checks = new Map<string, SourceCheck>();
  for (const company of report.companies) {
    for (const source of company.sources) {
      const { site, startedAt, durationMs, error, baseline, skipped, unavailable } = source;
      const check = checks.get(site) ?? { site, startedAt, durationMs, outcomes: [] };
      check.outcomes.push({
        company: company.name,
        error,
        unavailable: unavailable?.note,
        baseline,
        items: signals(source, report.window),
        skipped,
      });
      checks.set(site, check);
    }
  }
  return Array.from(checks.values()).sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0));
}

function Activity({ checks }: { checks: SourceCheck[] }) {
  const requests = checks.reduce((n, c) => n + (c.requests?.length ?? 0), 0);
  const parsed = checks.filter((c) => c.outcomes.some((o) => o.extracted !== undefined)).length;
  const skipped = checks.filter((c) => c.reader === "skipped").length;
  const unread = checks.filter((c) => c.reader === "unavailable").length;
  return (
    <p className="activity">
      <strong>
        {requests} HTTP {requests === 1 ? "request" : "requests"}
      </strong>
      {" · "}
      {parsed} {parsed === 1 ? "source" : "sources"} parsed
      {skipped > 0 && " · " + skipped + " skipped"}
      {unread > 0 && " · " + unread + " not fetched"}
    </p>
  );
}

function Trace({ run }: { run: Run }) {
  const { result, input, at, finishedAt, trigger } = run;
  const checks = sourceChecks(run.id);
  const snapshot = !trigger && result && savedReport(run.id)?.report;
  const tool = typeof trigger === "object" && trigger.tool;
  const toolCount = run.steps.reduce((n, step) => n + (step.tools?.length ?? 0), 0);
  const companies = result?.companies ?? input?.companies.length;
  const period = result?.window && windowLabel(result.window);
  return (
    <section className="panel trace">
      <div className="row trace-title">
        <div>
          <h2>
            Run trace <code>{run.id.slice(0, 8)}</code>
          </h2>
          <small>
            {dateTime(at)} · v{run.version}
            {period && " · " + period}
            {finishedAt && " · " + duration(finishedAt - at)}
          </small>
        </div>
        {result && (
          <Link className="button secondary" href={"/reports/" + run.id}>
            View report <ArrowUpRight />
          </Link>
        )}
      </div>
      <ol className="timeline">
        <li>
          <span className="step-icon">
            {tool ? <Wrench /> : trigger === "scheduled" ? <CalendarClock /> : <ListChecks />}
          </span>
          <h3>
            {tool ? (
              <>
                Eve tool call · <code>{tool}</code>
              </>
            ) : trigger === "dashboard" ? (
              "Manual run · Dashboard"
            ) : trigger === "scheduled" ? (
              "Scheduled run"
            ) : trigger === "direct" ? (
              "Direct run"
            ) : (
              "Watchlist"
            )}
            {trigger && !tool && (toolCount > 0 || finishedAt) && (
              <span className="badge">
                {toolCount ? toolCount + (toolCount === 1 ? " tool call" : " tool calls") : "No tool calls"}
              </span>
            )}
          </h3>
          <p>
            {companies === undefined
              ? run.error
                ? "Run stopped before scanning"
                : "Loading watchlist…"
              : companies + (companies === 1 ? " company" : " companies")}
            {input && (input.includeX ? " · Websites and X" : " · Websites only")}
          </p>
        </li>
        {run.steps.map((step, index) => (
          <li key={index}>
            <span className="step-icon agent">
              <Radio />
            </span>
            <h3>
              <code>{step.agent}</code>
              <span className="badge">Agent</span>
            </h3>
            <p>{stepStatus(step, run)}</p>
            {step.model && (
              <p>
                {step.model}
                {step.turns ? " · " + step.turns + " model turns" : ""}
              </p>
            )}
            {step.tools?.map((call, i) => (
              <div className="tool-call" key={i}>
                <strong>
                  <Wrench /> <code>{call.name}</code>
                </strong>
                <ToolStatus call={call} />
                <small>{duration(call.finishedAt - call.startedAt)}</small>
                <p>
                  {call.batch ? (
                    <>
                      {call.batch.read} of {call.batch.total} read · {call.batch.requests}{" "}
                      {call.batch.requests === 1 ? "request" : "requests"}
                      {call.batch.failed > 0 && " · " + call.batch.failed + " failed"}
                      {call.batch.unavailable > 0 && " · " + call.batch.unavailable + " skipped"}
                    </>
                  ) : (
                    <>
                      <code>{call.artifact}</code>
                      {call.bytes !== undefined && " · " + call.bytes.toLocaleString("en-US") + " bytes"}
                      {call.result && " · " + watchlistSummary(call.result)}
                    </>
                  )}
                </p>
                {call.error && <p className="trace-error">{call.error}</p>}
              </div>
            ))}
            {checks.has(index) && <Activity checks={checks.get(index)!} />}
          </li>
        ))}
        {result ? (
          <li>
            <span className="step-icon">
              <FileText />
            </span>
            <h3>report.md</h3>
            <p>
              {!result.checked || period ? "Report" : result.baseline ? "Baseline" : "Update"} saved
              {finishedAt && " · " + dateTime(finishedAt)}
            </p>
            <p>
              {result.checked} of {result.total} sources read · {result.count}{" "}
              {result.count === 1 ? "signal" : "signals"}
            </p>
          </li>
        ) : run.error ? (
          <li>
            <span className="step-icon">
              <CircleAlert />
            </span>
            <h3>Run failed</h3>
            <p>{run.error}</p>
          </li>
        ) : (
          <li>
            <p>Scan in progress. Refresh to check for the report.</p>
          </li>
        )}
      </ol>
      {snapshot && (
        <small className="legacy">
          This run predates request and tool tracing. Only saved source results
          {finishedAt ? " and timings" : ""} are available.
        </small>
      )}
      {snapshot && <SourceChecks key={run.id} checks={legacyChecks(snapshot)} />}
      {Array.from(checks, ([index, entries]) => (
        <SourceChecks
          key={run.id + index}
          id={"sources-" + index}
          checks={entries}
          step={run.steps.length > 1 ? "Step " + (index + 1) + " · " + run.steps[index].agent : undefined}
          period={period}
        />
      ))}
    </section>
  );
}
