import { io } from "next/cache";
import Link from "next/link";
import { ChevronRight, FileText, Workflow } from "lucide-react";
import { windowLabel } from "@/lib/window";
import { reportTitle } from "@/lib/report";
import { runs } from "@/lib/store";
import { blueprintName, dateTime } from "../format";

export const metadata = { title: "Reports" };

export default async function Reports() {
  await io();
  const history = runs()
    .flatMap(({ blueprint, result, finishedAt, input }) =>
      result
        ? [
            {
              ...result,
              blueprint,
              generatedAt: finishedAt ?? result.at,
              scope: input && input.companies.length <= 3 ? input.companies.join(", ") : undefined,
            },
          ]
        : [],
    )
    .sort((a, b) => b.generatedAt - a.generatedAt);
  const groups = Map.groupBy(history, (report) => report.blueprint);
  return (
    <>
      <div className="row heading top">
        <h1>Reports</h1>
      </div>
      {!history.length && (
        <div className="panel empty">
          <FileText />
          <h2>No reports yet</h2>
          <p>
            Run a <Link href="/blueprint">blueprint</Link> to generate your first report.
          </p>
        </div>
      )}
      {Array.from(groups, ([slug, entries]) => (
        <section key={slug} className="report-group">
          <div className="row group-title">
            <h2>
              <Link href={"/blueprint/" + slug}>
                <Workflow /> {blueprintName(slug)} <span className="count">{entries.length}</span>
              </Link>
            </h2>
          </div>
          <div className="panel records">
            <div className="record labels" aria-hidden="true">
              <span>Report</span>
              <span>Generated</span>
              <span>Companies</span>
              <span>Signals</span>
              <span>Sources read</span>
            </div>
            {entries.map((entry) => (
              <Link className="record" href={"/reports/" + entry.id} key={entry.id}>
                <div className="record-name">
                  <span className="file-icon">
                    <FileText />
                  </span>
                  <div>
                    <strong>{entry.title ?? reportTitle}</strong>
                    {entry.scope && <small>{entry.scope}</small>}
                  </div>
                  <span className="badge">
                    {!entry.checked
                      ? "No data"
                      : entry.window
                        ? windowLabel(entry.window)
                        : entry.baseline
                          ? "Baseline"
                          : "Update"}
                  </span>
                </div>
                <time dateTime={new Date(entry.generatedAt).toISOString()}>
                  {dateTime(entry.generatedAt)}
                </time>
                <span>
                  {entry.companies}
                  <span className="mobile"> {entry.companies === 1 ? "company" : "companies"}</span>
                </span>
                <span>
                  {entry.count}
                  <span className="mobile"> {entry.count === 1 ? "signal" : "signals"}</span>
                </span>
                <span>
                  {entry.checked}/{entry.total}
                  <span className="mobile"> sources read</span>
                </span>
                <ChevronRight />
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
