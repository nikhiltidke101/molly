"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowUpRight, BookOpen, X } from "lucide-react";
import type { Citation } from "@/lib/store";
import { showEvidence } from "./actions";
import styles from "./store.module.css";

export function locationLabel(locator: string) {
  if (locator.startsWith("json:")) return locator.slice(5) || "JSON root";
  const [type, index] = locator.split(":");
  return (type === "csv" ? "Row " : type === "web" ? "Source " : "Passage ") + index;
}

export function CitationButton({ citation, children }: { citation: Citation; children?: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [visible, setVisible] = useState(false);
  const [evidence, setEvidence] = useState<Awaited<ReturnType<typeof showEvidence>> | null>(null);

  async function open() {
    setEvidence(null);
    setVisible(true);
    try {
      setEvidence(await showEvidence(citation));
    } catch {
      setEvidence(undefined);
    }
  }

  return (
    <>
      <button type="button" className={styles.cite} aria-haspopup="dialog" onClick={open}>
        {children ?? <><BookOpen /> {locationLabel(citation.locator)}</>}
      </button>
      {visible && createPortal(
      <dialog
        ref={(element) => {
          dialog.current = element;
          if (element && !element.open) element.showModal();
        }}
        onClose={() => setVisible(false)}
        className={styles.drawer}
        aria-labelledby={title}
      >
        <div className={styles.row}>
          <h2 id={title}>Source evidence</h2>
          <button type="button" aria-label="Close evidence" onClick={() => dialog.current?.close()}><X /></button>
        </div>
        {evidence === null ? <p role="status">Loading evidence…</p> : !evidence ? (
          <p role="alert">The cited passage could not be found in this version.</p>
        ) : (
          <>
            <h3>{evidence.name}</h3>
            <p>Version {evidence.version} · {locationLabel(citation.locator)}</p>
            {evidence.source && (
              <p>
                <a href={evidence.source.url} rel="noreferrer" target="_blank">{evidence.source.url} <ArrowUpRight /></a>
                <small>Checked {new Date(evidence.source.at).toLocaleString()}</small>
              </p>
            )}
            {evidence.section && <h3>{evidence.section}</h3>}
            <div className={styles.context}>
              <p>{evidence.before}</p>
              <mark>{evidence.text}</mark>
              <p>{evidence.after}</p>
            </div>
            <Link href={"/store/" + encodeURIComponent(citation.versionId)} onClick={() => dialog.current?.close()}>
              Open this version <ArrowUpRight />
            </Link>
          </>
        )}
      </dialog>, document.body)}
    </>
  );
}
