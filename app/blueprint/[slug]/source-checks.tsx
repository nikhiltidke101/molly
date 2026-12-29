"use client";

import { useState } from "react";
import { ArrowUpRight, ChevronRight, CircleAlert, Search } from "lucide-react";
import type { HttpRequest, SourceCheck } from "@/agents/molly/trace";
import { duration } from "../../format";

function hasError(check: SourceCheck) {
  return check.outcomes.some((outcome) => outcome.error);
}

function hasSignals(check: SourceCheck) {
  return check.outcomes.some((outcome) => outcome.items.length > 0);
}

function clock(ms: number) {
  return new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" });
}

function count(n: number, noun: string) {
  return n + " " + noun + (n === 1 ? "" : "s");
}

function Request({ request }: { request: HttpRequest }) {
  return (
    <div className="request">
      <div>
        <code>
          {request.method} {request.url}
          {request.endpoint && " · " + request.endpoint}
        </code>
        <small>
          {clock(request.startedAt)} IST · {duration(request.durationMs)}
          {request.costUsd !== undefined && " · $" + request.costUsd}
          {request.maxCostUsd !== undefined &&
            request.costUsd === undefined &&
            " · cost unknown (cap $" + request.maxCostUsd + ")"}
          {request.bytes !== undefined && " · " + request.bytes.toLocaleString("en-US") + " bytes"}
        </small>
        {request.error && <small className="trace-error">{request.error}</small>}
      </div>
      <span className={"badge " + (request.error ? "failed" : request.status === 200 ? "complete" : "")}>
        {request.status ?? "No response"}
      </span>
    </div>
  );
}

function Details({ check, period }: { check: SourceCheck; period?: string }) {
  const requests = check.requests ?? [];
  return (
    <div className="operations">
      {check.tool && (
        <strong>
          <code>{check.tool}</code>
        </strong>
      )}
      {requests.length > 0 && (
        <div>
          <strong>Fetch</strong>
          {requests.map((request, i) => (
            <Request key={i} request={request} />
          ))}
        </div>
      )}
      {check.reader === "skipped" && <p>Skipped before sending a request.</p>}
      {check.warning && <p className="trace-error">{check.warning}</p>}
      {check.reader === "unavailable" && (
        <p>{check.outcomes[0]?.unavailable ?? "This source cannot be read."}</p>
      )}
      {check.reader === "custom" && !requests.length && (
        <p>Custom page reader · No HTTP requests recorded.</p>
      )}
      {check.outcomes.map(({ company, extracted, items, skipped, content, unavailable, error }) => {
        const excluded = skipped ? skipped.outside + skipped.undated + skipped.unrelated : 0;
        const limited = (extracted ?? 0) - excluded - items.length;
        return (
          <div key={company}>
            {check.outcomes.length > 1 && <strong>{company}</strong>}
            {error && error !== requests.at(-1)?.error && <p className="trace-error">{error}</p>}
            {unavailable && check.outcomes.length > 1 && <p>{unavailable}</p>}
            {extracted !== undefined && (
              <p>
                <strong>Extract</strong> · {count(extracted, "candidate")}
              </p>
            )}
            {content && (
              <p>
                <strong>Page text</strong> ·{" "}
                {content.changed ? content.added + " added · " + content.removed + " removed" : "unchanged"}
              </p>
            )}
            {skipped && (
              <p>
                <strong>Filter</strong>
                {period && " · " + period}
                {" · "}
                {skipped.outside} outside window · {skipped.undated} without a reliable date
                {!!skipped.unrelated && " · " + skipped.unrelated + " other posts"}
                {limited > 0 && " · " + limited + " removed by limits or deduplication"}
              </p>
            )}
            {!error && (
              <p>
                <strong>Result</strong> · {count(items.length, "signal")}
              </p>
            )}
            {items.map((item, i) => (
              <a key={i} href={item.url} rel="noreferrer" target="_blank">
                {item.title} <ArrowUpRight />
                {item.date && <small>{item.date}</small>}
              </a>
            ))}
          </div>
        );
      })}
      <a className="open-source" href={"https://" + check.site} rel="noreferrer" target="_blank">
        Open source <ArrowUpRight />
      </a>
    </div>
  );
}

function SourceRow({ check, period }: { check: SourceCheck; period?: string }) {
  const [open, setOpen] = useState(false);
  const requests = check.requests ?? [];
  const last = requests.at(-1);
  const action = last
    ? last.method + " " + (last.status ?? "failed")
    : check.reader === "skipped"
      ? "Skipped"
      : check.reader === "unavailable"
        ? "Not fetched"
        : check.reader === "custom"
          ? "Reader"
          : "Source";
  return (
    <details className="source" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <ChevronRight />
        <span className={"badge method " + (check.warning || hasError(check) ? "partial" : last ? "complete" : "")}>
          {action}
        </span>
        <span className="source-label">
          {check.site}
          {requests.length > 1 && <span className="redirects"> · {count(requests.length, "request")}</span>}
          {check.outcomes.map((o) => (
            <small key={o.company}>
              {o.company} ·{" "}
              {o.error ?? o.unavailable ?? (
                <>
                  {o.baseline !== undefined && (o.baseline ? "Baseline · " : "Compared · ")}
                  {count(o.items.length, "signal")}
                </>
              )}
            </small>
          ))}
        </span>
        {check.startedAt !== undefined && (
          <small className="timing">
            {clock(check.startedAt)}
            {check.durationMs !== undefined && <span>{duration(check.durationMs)}</span>}
          </small>
        )}
      </summary>
      {open && <Details check={check} period={period} />}
    </details>
  );
}

export function SourceChecks({
  id,
  checks,
  step,
  period,
}: {
  id?: string;
  checks: SourceCheck[];
  step?: string;
  period?: string;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"signals" | "issues" | "unread">();
  const issues = checks.filter(hasError);
  const unread = checks.filter((check) => check.reader === "unavailable");
  const hits = checks.filter(hasSignals);
  const term = query.trim().toLowerCase();
  const visible =
    filter === "issues" ? issues : filter === "unread" ? unread : filter === "signals" ? hits : checks;
  const matches = term
    ? visible.filter(({ site, tool, outcomes, requests }) =>
        [
          site,
          tool ?? "",
          ...outcomes.map((o) => o.company),
          ...(requests ?? []).map((r) => r.method + " " + r.status + " " + r.url + " " + (r.endpoint ?? "")),
        ].some((s) => s.toLowerCase().includes(term)),
      )
    : visible;
  return (
    <section className="source-checks" id={id}>
      {step && <small>{step}</small>}
      <div className="row">
        <h3>
          Source checks <span className="count">{checks.length}</span>
        </h3>
        <div className="check-filters">
          {hits.length > 0 && (
            <button
              className="issue-toggle hits"
              aria-pressed={filter === "signals"}
              onClick={() => setFilter(filter === "signals" ? undefined : "signals")}
            >
              {hits.length} with signals
            </button>
          )}
          {issues.length > 0 && (
            <button
              className="issue-toggle"
              aria-pressed={filter === "issues"}
              onClick={() => setFilter(filter === "issues" ? undefined : "issues")}
            >
              <CircleAlert /> {issues.length} failed
            </button>
          )}
          {unread.length > 0 && (
            <button
              className="issue-toggle"
              aria-pressed={filter === "unread"}
              onClick={() => setFilter(filter === "unread" ? undefined : "unread")}
            >
              {unread.length} not fetched
            </button>
          )}
        </div>
      </div>
      <label className="search">
        <Search />
        <input
          type="search"
          aria-label="Filter sources"
          placeholder="Filter by tool, company, URL or HTTP status"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {!matches.length && <p className="empty">No sources match this filter.</p>}
      {matches.map((check) => (
        <SourceRow key={check.site} check={check} period={period} />
      ))}
    </section>
  );
}
