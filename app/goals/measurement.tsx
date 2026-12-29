"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TrendingUp, TrendingDown } from "lucide-react";
import { CitationButton } from "@/app/store/citation";
import { progress, type Goal } from "@/db/goals/model";
import type { Candidate } from "@/db/goals/extract";
import { inspectData } from "./actions";
import { useSave } from "./forms";
import s from "./goals.module.css";

export type Files = { name: string; versionId: string }[];

export function Metric({ goal }: { goal: Goal }) {
  const { current, delta, percent, met } = progress(goal);
  const latest = goal.observations.at(-1);
  const improving = delta && ((goal.direction === "higher") === (delta > 0));
  const values = goal.observations.slice(-30);
  const range = values.map(o => o.value).concat(goal.target);
  const min = Math.min(...range);
  const max = Math.max(...range);
  const y = (value: number) => max === min ? 50 : 90 - 80 * (value - min) / (max - min);
  const x = (index: number) => 4 + 492 * index / Math.max(1, values.length - 1);
  return <section className={s.card}>
    <div className={s.row}>
      <div>
        <strong>{goal.metric}</strong>
        <div className={s.flex}>
          <strong className={s.value}>{current ?? "—"}</strong>
          {delta !== undefined && <span className={improving ? s.good : s.badge}>
            {delta > 0 ? <TrendingUp /> : delta < 0 ? <TrendingDown /> : null}
            {delta > 0 ? "+" : ""}{Number(delta.toFixed(3))}{percent !== undefined && " (" + percent + "%)"} since baseline
          </span>}
        </div>
        {latest ? <small>Through {latest.end}</small> : <small>No measurements yet</small>}
      </div>
      <div>
        <small>{met ? "Target met" : "Target"} · {goal.deadline}</small>
        <h2>{goal.direction === "higher" ? "≥" : "≤"} {goal.target}</h2>
      </div>
    </div>
    {values.length > 1 && <div>
      <svg className={s.trend} viewBox="0 0 500 100" role="img"
        aria-label={goal.metric + " from " + values[0].value + " to " + current + ". Target " + goal.target}>
        <line x1={0} x2={500} y1={y(goal.target)} y2={y(goal.target)} stroke="#a39780" strokeDasharray="5 4" />
        <polyline points={values.map((v, i) => x(i) + "," + y(v.value)).join(" ")} fill="none" stroke="currentColor" />
        {values.map((o,i) => <circle key={o.end} cx={x(i)} cy={y(o.value)} r="3" fill="currentColor">
          <title>{o.end} · {o.value}</title>
        </circle>)}
      </svg>
      <div className={s.row}><small>{values[0].end}</small><small>Dashed line · Target</small><small>{latest?.end}</small></div>
    </div>}
    <div className={s.row}><small>{goal.source} · {goal.windowDays} days {goal.filters && " · " + goal.filters}</small>
      {latest?.citation && <CitationButton citation={latest.citation}>View latest evidence</CitationButton>}
    </div>
  </section>;
}

export function Measurement({ goal, files, close }: { goal: Goal; files: Files; close: () => void }) {
  const [data, setData] = useState<Candidate[]>([]);
  const [version, setVersion] = useState("");
  const [index, setIndex] = useState(0);
  const [loading, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const { save, busy, notice } = useSave();
  const router = useRouter();
  const choice = data[index];
  function select(versionId: string) {
    setVersion(versionId);
    setIndex(0);
    setData([]);
    setFailed(false);
    if (versionId) start(async () => {
      try { setData(await inspectData(goal.id, versionId)); }
      catch { setFailed(true); }
    });
  }

  return <form className={s.form} onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const end = String(form.get("end"));
    const goalId = goal.id;
    const done = () => { close(); router.refresh(); };
    if (version && choice) save({
      type: "import", goalId, citation: choice.citation, field: choice.field, end, confirm: form.has("confirm"),
    }, done);
    else if (!version) save({ type: "measure", goalId, value: Number(form.get("value")), end }, done);
  }}>
    <h2>Add measurement</h2>
    <p>{goal.primary} · {goal.metric} · {goal.source} · {goal.windowDays} days {goal.filters && " · " + goal.filters}</p>
    <label>Use data from<select disabled={loading} value={version} onChange={e => select(e.target.value)}>
      <option value="">Manual entry</option>
      {files.map(file => <option key={file.versionId} value={file.versionId}>{file.name}</option>)}
    </select></label>
    {!version ? <label>Measured value<input name="value" required type="number" step="any" /></label> :
      loading ? <p role="status">Reading file…</p> : failed ? <p role="alert">Could not read this version.</p> :
      !choice ? <p>No matching values. Include a column or JSON field named “{goal.metric}”, or fields named “metric” and “value”. Check the subject, source and dates.</p> : <>
        <label>Matching value<select value={index} onChange={e => setIndex(Number(e.target.value))}>
          {data.map((c, i) => <option value={i} key={i}>{c.value} · {c.end || "No date"} · {c.citation.locator} · {c.field}</option>)}
        </select></label>
        <CitationButton citation={choice.citation}>Inspect source</CitationButton>
        {choice.missing.length > 0 && <label className={s.check} key={index}>
          <input required name="confirm" type="checkbox" /> I verified the {choice.missing.join(", ")} for this goal.
        </label>}
      </>}
    {(!version || choice) && <label>Period ending<input required key={version + index} name="end" type="date"
      defaultValue={choice?.end} readOnly={Boolean(choice?.end)} /></label>}
    {notice}
    <div className={s.flex}>
      <button disabled={busy || loading || Boolean(version && !choice)} className={s.primary}>Save measurement</button>
      <button type="button" className={s.button} onClick={close}>Cancel</button>
    </div>
  </form>;
}
