"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, Copy, ListChecks, X } from "lucide-react";
import { googleLink, proposedRow, sheetHeaders, type Finding } from "@/app/reports/[slug]/tracker";
import styles from "./actionables.module.css";

function WorkspaceLink({
  kind,
  value,
  onChange,
}: {
  kind: "document" | "spreadsheets";
  value: string;
  onChange: (value: string) => void;
}) {
  const doc = kind === "document";
  const link = googleLink(value, kind);
  return (
    <div>
      <div className={styles.link}>
        <input
          type="url"
          aria-label={doc ? "Google Doc URL" : "Google Sheet URL"}
          placeholder={doc ? "Google Doc URL (optional)" : "Google Sheet URL (optional)"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {(link || !value) && (
          <a
            href={link || (doc ? "https://docs.new" : "https://sheets.new")}
            target="_blank"
            rel="noreferrer"
          >
            {link ? "Open" : "New"} {doc ? "Doc" : "Sheet"} <ArrowUpRight />
          </a>
        )}
      </div>
      {value && !link && (
        <small role="alert">Enter a Google {doc ? "Docs" : "Sheets"} link from docs.google.com.</small>
      )}
    </div>
  );
}

export function Actionables({ reportId, reportUrl, findings }: { reportId: string; reportUrl?: string; findings: Finding[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const [action, setAction] = useState("");
  const [sheet, setSheet] = useState("");
  const [brief, setBrief] = useState("");
  const [message, setMessage] = useState("");
  const briefKey = "molly.brief." + reportId;
  const sheetKey = "molly.actionables";

  function open() {
    setMessage("");
    try {
      setSheet(localStorage.getItem(sheetKey) ?? "");
      setBrief(localStorage.getItem(briefKey) ?? "");
    } catch {
      setMessage("Browser storage is unavailable. You can still copy and paste.");
    }
    dialog.current?.showModal();
  }

  function remember(key: string, value: string) {
    const doc = key === briefKey;
    if (doc) setBrief(value);
    else setSheet(value);
    if (value && !googleLink(value, doc ? "document" : "spreadsheets")) return;
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch {
      setMessage("This browser could not save the link.");
    }
  }

  async function copy(what: "row" | "headers" | "report") {
    try {
      if (what === "report") {
        const body = document.getElementById("report-body")!;
        const plain = body.cloneNode(true) as HTMLElement;
        for (const link of plain.querySelectorAll<HTMLAnchorElement>("a[href]")) {
          link.append(" (" + link.href + ")");
        }
        const text = Array.from(plain.children, (block) => block.textContent).join("\n\n");
        if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
          await navigator.clipboard.write([
            new ClipboardItem({
              "text/html": new Blob([body.innerHTML], { type: "text/html" }),
              "text/plain": new Blob([text], { type: "text/plain" }),
            }),
          ]);
        } else {
          await navigator.clipboard.writeText(text);
        }
        setMessage("Report copied. Paste it into your Google Doc.");
      } else if (what === "headers") {
        await navigator.clipboard.writeText(sheetHeaders.join("\t"));
        setMessage("Headers copied. Paste into cell A1 of an empty sheet.");
      } else {
        const doc = googleLink(brief, "document");
        if (brief && !doc) return setMessage("Fix or clear the Google Doc URL first.");
        if (!action.trim()) return setMessage("Enter a follow-up to copy.");
        const report = new URL(reportUrl ?? "/reports/" + encodeURIComponent(reportId), location.origin);
        await navigator.clipboard.writeText(proposedRow(action, findings[index], doc, report.href));
        setMessage("Row copied. Paste into column A of the next empty row in Sheets.");
      }
    } catch {
      setMessage("Could not copy. Allow clipboard access in this browser and try again.");
    }
  }

  return (
    <>
      <button className="button primary" onClick={open} aria-haspopup="dialog">
        <ListChecks /> Actionables
      </button>
      <dialog className={styles.dialog} ref={dialog} aria-labelledby="actionables-heading">
        <div className="row">
          <h2 id="actionables-heading">Actionables</h2>
          <button aria-label="Close" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        <p>Copy a proposed follow-up to Google Sheets. Manage ownership and status there.</p>
        <div className={styles.fields} onChangeCapture={() => setMessage("")}>
          {findings.length > 0 && (
            <label>
              Source
              <span className={styles.source}>
                <select value={index} onChange={(event) => setIndex(Number(event.target.value))}>
                  {findings.map((item, i) => (
                    <option key={i} value={i}>
                      {item.company} · {item.title}
                    </option>
                  ))}
                  <option value={-1}>Entire report</option>
                </select>
                <ChevronDown aria-hidden="true" />
              </span>
            </label>
          )}
          <label>
            Follow-up
            <textarea
              rows={2}
              placeholder="What should we do next?"
              value={action}
              onChange={(e) => setAction(e.target.value)}
            />
          </label>
          <div className="row">
            <strong>Report brief</strong>
            <button className={styles.copy} onClick={() => copy("report")}>
              <Copy /> Copy report for Docs
            </button>
          </div>
          <WorkspaceLink kind="document" value={brief} onChange={(v) => remember(briefKey, v)} />
          <div className="row">
            <strong>Action tracker</strong>
            <button className={styles.copy} onClick={() => copy("headers")}>
              <Copy /> Copy headers
            </button>
          </div>
          <WorkspaceLink kind="spreadsheets" value={sheet} onChange={(v) => remember(sheetKey, v)} />
          <small>This browser remembers one Sheet for all reports and a separate Doc for each report.</small>
        </div>
        <div className={styles.footer}>
          <small role="status">{message}</small>
          <button className="button primary" onClick={() => copy("row")}>
            <Copy /> Copy row
          </button>
        </div>
      </dialog>
    </>
  );
}
