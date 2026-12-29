import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Activity, ArrowLeft, CodeXml, Download, FileText } from "lucide-react";
import Markdown from "react-markdown";
import { reportFindings } from "@/app/reports/[slug]/tracker";
import { savedReport } from "@/db/runs";
import { runUrl } from "../../format";
import { Actionables } from "./actionables";

export const metadata = { title: "Report" };

function anchor(title: string) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

export default async function Report({ params, searchParams }: PageProps<"/reports/[slug]">) {
  const [{ slug }, { view }] = await Promise.all([params, searchParams, io()]);
  const saved = savedReport(slug);
  if (!saved) notFound();
  const { run, markdown } = saved;
  const raw = view === "markdown";
  const sections = Array.from(markdown.matchAll(/^## (.+)$/gm), (match) => match[1]);
  const outline = !raw && sections.length > 1;
  return (
    <>
      <div className="row document-actions">
        <Link className="back" href="/reports">
          <ArrowLeft /> Reports
        </Link>
        <div className="actions">
          {!raw && <Actionables key={slug} reportId={slug} findings={reportFindings(saved.report)} />}
          <Link className="button secondary" href={runUrl(run.blueprint, run.id)}>
            <Activity /> View run
          </Link>
          <Link className="button secondary" href={"/reports/" + slug + (raw ? "" : "?view=markdown")}>
            {raw ? (
              <>
                <FileText /> Preview
              </>
            ) : (
              <>
                <CodeXml /> Markdown
              </>
            )}
          </Link>
          <a
            className="button secondary"
            aria-label="Download Markdown"
            download={run.blueprint + "-" + run.id.slice(0, 8) + ".md"}
            href={"data:text/markdown;charset=utf-8," + encodeURIComponent(markdown)}
          >
            <Download /> <span>Download</span>
          </a>
        </div>
      </div>
      <div className={outline ? "reader" : "single-document"}>
        {outline && (
          <aside className="outline">
            <h2>In this report</h2>
            {sections.map((section) => (
              <a key={section} href={"#" + anchor(section)}>
                {section}
              </a>
            ))}
          </aside>
        )}
        <article id="report-body" className="panel document">
          {raw ? (
            <pre>{markdown}</pre>
          ) : (
            <Markdown
              skipHtml
              disallowedElements={["img"]}
              components={{
                h2: ({ children }) => <h2 id={anchor(String(children))}>{children}</h2>,
                a: ({ href, children }) => (
                  <a href={href} target="_blank" rel="noreferrer">
                    {children}
                  </a>
                ),
              }}
            >
              {markdown}
            </Markdown>
          )}
        </article>
      </div>
    </>
  );
}
