"use client";

import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import {
  ChartColumn, FileJson, FileText, LayoutGrid, List, MessageSquareText,
  Search, Table2, Upload, X,
} from "lucide-react";
import type { StoreSummary } from "@/lib/store";
import { upload } from "./actions";
import styles from "./store.module.css";

const subscribe = () => () => {};

const types = {
  csv: { label: "Table", icon: Table2 },
  report: { label: "Report", icon: ChartColumn },
  md: { label: "Document", icon: FileText },
  json: { label: "JSON", icon: FileJson },
  reply: { label: "Reply", icon: MessageSquareText },
};

function category(item: StoreSummary) {
  return item.kind === "document" ? item.format : item.kind;
}

function Preview({ type }: { type: keyof typeof types }) {
  const { icon: Icon, label } = types[type];
  return (
    <div className={styles.preview} data-kind={type}>
      <span><Icon /> {label}</span>
      <div aria-hidden="true"><i /><i /><i /><i /></div>
    </div>
  );
}

function FileCard({ item }: { item: StoreSummary }) {
  const type = category(item);
  const unit = type === "csv" ? "row" : type === "json" ? "field" : "passage";
  const author = item.agent?.replace(/[_-]/g, " ") ?? (item.kind === "document" ? "Nikhil" : "Molly");
  return (
    <Link className={styles.card} href={"/store/" + encodeURIComponent(item.versionId)} prefetch={false}>
      <Preview type={type} />
      <div className={styles.description}>
        <h3>{item.name}</h3>
        <p>{item.count} {unit}{item.count === 1 ? "" : "s"}{item.version > 1 && " · v" + item.version}</p>
      </div>
      <div className={styles.author}>
        <span data-kind={type}>{author[0].toUpperCase()}</span>
        <strong>{author}</strong>
        <time dateTime={new Date(item.at).toISOString()}>
          {new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "Asia/Kolkata" }).format(item.at)}
        </time>
      </div>
    </Link>
  );
}

export function Library({ files, initialQuery }: { files: StoreSummary[]; initialQuery: string }) {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const picker = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState(initialQuery);
  const [list, setList] = useState(false);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Awaited<ReturnType<typeof upload>>>();
  const matching = files.filter((file) =>
    [file.name, file.agent?.replace(/[_-]/g, " ")].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  const visible = matching.filter((file) => filter === "all" || category(file) === filter);

  function submit(file?: File) {
    if (!file) return;
    if (file.size > 768 * 1024) return setResult({ error: "Choose a file up to 768 KB." });
    const form = new FormData();
    form.set("file", file);
    start(async () => {
      try {
        const saved = await upload(form);
        if (!saved.error) {
          setQuery("");
          setFilter("all");
        }
        setResult(saved);
      } catch {
        setResult({ error: "Upload failed. Check your connection and try again." });
      }
    });
  }

  return (
    <section className={styles.library}>
      <div className={styles.row}>
        <h1>Store</h1>
        <div className={styles.tools}>
          <label className={styles.search}>
            <Search />
            <input type="search" aria-label="Search files" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search files" />
          </label>
          {ready && <input type="file" hidden ref={picker} accept=".md,.csv,.json" aria-label="Choose a file"
            onChange={(event) => { submit(event.target.files?.[0]); event.target.value = ""; }} />}
          <button className={styles.primary} type="button" onClick={() => picker.current?.click()} disabled={pending || !ready}>
            <Upload /> {pending ? "Uploading…" : "Upload"}
          </button>
        </div>
      </div>
      <div className={styles.row}>
        <div className={styles.filters} role="group" aria-label="File type">
          <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All <span>{matching.length}</span></button>
          {Object.entries(types).map(([type, { icon: Icon, label }]) => (
            <button key={type} aria-pressed={filter === type} onClick={() => setFilter(type)}>
              <Icon /> {label === "JSON" ? label : label === "Reply" ? "Replies" : label + "s"}
              <span>{matching.filter((item) => category(item) === type).length}</span>
            </button>
          ))}
        </div>
        <div className={styles.toggle} role="group" aria-label="Display">
          <button onClick={() => setList(true)} aria-label="List view" aria-pressed={list}><List /></button>
          <button onClick={() => setList(false)} aria-label="Grid view" aria-pressed={!list}><LayoutGrid /></button>
        </div>
      </div>
      {result && !pending && (
        <div className={styles.notice} role={result.error ? "alert" : "status"}>
          {result.error ?? (
            <Link href={"/store/" + encodeURIComponent(result.versionId!)}>
              Saved {result.name} · Version {result.version}
            </Link>
          )}
          <button type="button" aria-label="Dismiss" onClick={() => setResult(undefined)}><X /></button>
        </div>
      )}
      {visible.length ? (
        <div className={list ? styles.list : styles.grid}>{visible.map((file) => <FileCard key={file.id} item={file} />)}</div>
      ) : files.length || query || filter !== "all" ? (
        <div className={styles.blank}>
          <h2>No matching files</h2>
          <button className={styles.secondary} onClick={() => { setFilter("all"); setQuery(""); }}>Clear filters</button>
        </div>
      ) : (
        <div className={styles.blank}>
          <div className={styles.stack} aria-hidden="true"><Preview type="csv" /><Preview type="report" /><Preview type="md" /></div>
          <h2>Give Molly a reference</h2>
          <p>Upload a Markdown, CSV or JSON file up to 768 KB.<br />Reports and saved replies will appear here too.</p>
          <button className={styles.secondary} onClick={() => picker.current?.click()} disabled={pending || !ready}>
            <Upload /> Upload your first file
          </button>
        </div>
      )}
    </section>
  );
}
