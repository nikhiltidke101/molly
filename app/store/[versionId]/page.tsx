import { ReportReviews } from "@/app/goals/report-reviews";
import { Children, type ReactNode } from "react";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Activity, ArrowLeft, ArrowUpRight, ChevronDown, Target } from "lucide-react";
import Markdown from "react-markdown";
import { Actionables } from "@/app/reports/[slug]/actionables";
import { requireOwner } from "@/lib/owner";
import { csvRows, history, passages, readVersion, type StoreItem } from "@/lib/store";
import { CitationButton } from "../citation";
import styles from "../store.module.css";

export const metadata = { title: "File · Store" };

function Document({ item }: { item: StoreItem }) {
  function withSources(children: ReactNode) {
    return Children.map(children, (child) => {
      if (typeof child !== "string" || !item.citations?.length) return child;
      return child.split(/(\[\d+\])/g).map((part, index) => {
        const source = index % 2 && item.citations?.[Number(part.slice(1, -1)) - 1];
        return source ? <CitationButton key={index} citation={source}>{part}</CitationButton> : part;
      });
    });
  }
  return (
    <article id="report-body" className={styles.markdown}>
      <Markdown
        skipHtml
        disallowedElements={["img"]}
        components={{
          a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>,
          p: ({ children }) => <p>{withSources(children)}</p>,
          li: ({ children }) => <li>{withSources(children)}</li>,
        }}
      >
        {item.text}
      </Markdown>
    </article>
  );
}

function Evidence({ item, page }: { item: StoreItem; page: number }) {
  const csv = item.format === "csv" ? csvRows(item) : undefined;
  const blocks = csv ?? passages(item);
  const pages = Math.ceil(blocks.length / 50);
  const current = Math.min(Math.max(1, page), pages);
  const start = (current - 1) * 50;
  const link = (n: number) => "/store/" + encodeURIComponent(item.versionId) + "?page=" + n + "#evidence";
  return (
    <>
      <div className={styles.table}>
        <table>
          <thead>
            <tr>
              <th>Evidence</th>
              {csv ? Object.keys(csv[0].values).map((key) => <th key={key}>{key}</th>) : <th>Passage</th>}
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {blocks.slice(start, start + 50).map((block) => {
              const citation = { versionId: item.versionId, locator: block.locator };
              const query = new URLSearchParams({ version: item.versionId, locator: block.locator });
              return (
                <tr key={block.locator}>
                  <td><CitationButton citation={citation} /></td>
                  {"values" in block ? Object.entries(block.values).map(([key, value]) => <td key={key}>{value}</td>) :
                    <td>{block.text.length > 220 ? block.text.slice(0, 220) + "…" : block.text}</td>}
                  <td><Link prefetch={false} href={"/goals/new?" + query}><Target /> Use in goal</Link></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {pages > 1 && <div className={styles.pagination}>
        {current > 1 && <Link href={link(current - 1)}>Previous</Link>}
        <span>Page {current} of {pages}</span>
        {current < pages && <Link href={link(current + 1)}>Next</Link>}
      </div>}
    </>
  );
}

export default async function StoreVersion({ params, searchParams }: {
  params: Promise<{ versionId: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  await io();
  await requireOwner();
  const [{ versionId }, { page }] = await Promise.all([params, searchParams]);
  const item = await readVersion(versionId);
  if (!item) notFound();

  const versions = await history(item.id);
  const path = "/store/" + encodeURIComponent(versionId);
  const findings = item.sources?.map(({ url, text }) => ({
    company: new URL(url).hostname,
    title: text.slice(0, 100),
    url,
  })) ?? [];
  const evidence = <Evidence item={item} page={Math.trunc(Number(page)) || 1} />;

  return (
    <section className={styles.file}>
      <div className={styles.row}>
        <Link href="/store" className={styles.back}><ArrowLeft /> Store</Link>
        <div className={styles.tools}>
          {item.kind === "report" && <Actionables reportId={versionId} reportUrl={path} findings={findings} />}
          {item.runId && <Link className={styles.secondary} href={"/agents/runs/" + encodeURIComponent(item.runId)}>
            <Activity /> View run
          </Link>}
          <a className={styles.secondary} href={"data:text/plain;charset=utf-8," + encodeURIComponent(item.text)}
            download={item.name.endsWith("." + item.format) ? item.name : item.name + "." + item.format}>Download</a>
        </div>
      </div>
      <div className={styles.title}>
        <h1>{item.name}</h1>
        <p>{item.agent?.replace(/[_-]/g, " ") ?? (item.kind === "document" ? "Nikhil" : "Molly")} · {new Date(item.at).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "Asia/Kolkata" })} · Version {item.version}</p>
        {versions.length > 1 && (
          <details className={styles.versions}>
            <summary>Version history <ChevronDown /></summary>
            {versions.map((v, index) => (
              <Link key={v.versionId} href={"/store/" + encodeURIComponent(v.versionId)}
                aria-current={versionId === v.versionId ? "page" : undefined}>
                Version {v.version}{index === 0 && " · Latest"}
              </Link>
            ))}
          </details>
        )}
      </div>
      <ReportReviews versionId={item.versionId}/>
      {item.format === "md" ? (
        <>
          <details className={styles.choose} open={!!page} id="evidence">
            <summary><Target /> Choose a passage for a goal <ChevronDown /></summary>
            {evidence}
          </details>
          <Document item={item} />
          {(!!item.citations?.length || !!item.sources?.length) && (
            <div className={styles.sources}>
              <h2>Sources</h2>
              {item.citations?.map((source, index) => (
                <CitationButton key={index} citation={source}>[{index + 1}] {source.locator}</CitationButton>
              ))}
              {item.sources?.map(({ url }, i) => (
                <CitationButton key={url + i} citation={{ versionId, locator: "web:" + (i + 1) }}>
                  <ArrowUpRight /> {new URL(url).hostname} · Source {i + 1}
                </CitationButton>
              ))}
            </div>
          )}
        </>
      ) : <div id="evidence">{evidence}</div>}
    </section>
  );
}
