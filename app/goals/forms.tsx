"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check } from "lucide-react";
import type { Command, Evidence, Goal } from "@/db/goals/model";
import { CitationButton } from "@/app/store/citation";
import { saveGoal } from "./actions";
import s from "./goals.module.css";

export function useSave() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  function save(command: Command, after?: (id: string) => void) {
    setError("");
    start(async () => {
      try {
        const result = await saveGoal(command);
        if (result.id) {
          if (after) after(result.id);
          else router.refresh();
        } else setError(result.error || "Unable to save.");
      } catch {
        setError("Could not connect to the workspace. Please try again.");
      }
    });
  }
  return { save, busy, notice: error && <p className={s.error} role="alert"><AlertCircle /> {error}</p> };
}

function lines(value: string) {
  return value.split("\n").map(v => v.trim()).filter(Boolean);
}

function GoalFields({ goal }: { goal?: Goal }) {
  const locked = Boolean(goal?.observations.length);
  return <>
    <label>Goal name<input name="title" required defaultValue={goal?.title} placeholder="Reach the top five for customer support software" /></label>
    <label>Primary subject<input name="primary" required readOnly={locked} defaultValue={goal?.primary} placeholder="Keyword, page or company" /></label>
    <label>Related subjects · optional<textarea name="related" rows={2} defaultValue={goal?.related.join("\n")} placeholder="One per line" /></label>
    {locked && <small>This goal has measurements. Its subject, metric and scope stay fixed so results remain comparable.</small>}
    <div className={s.fields}>
      <label>Metric<input required name="metric" defaultValue={goal?.metric} readOnly={locked} placeholder="Clicks" /></label>
      <label>Direction<select name="direction" defaultValue={goal?.direction || "higher"}>
        {(!locked || goal?.direction === "higher") && <option value="higher">At least</option>}
        {(!locked || goal?.direction === "lower") && <option value="lower">At most</option>}
      </select></label>
      <label>Target<input required type="number" step="any" name="target" defaultValue={goal?.target} /></label>
      <label>Review date<input required type="date" name="deadline" defaultValue={goal?.deadline} /></label>
      <label>Source<input required name="source" defaultValue={goal?.source || "Google Search Console"} readOnly={locked} /></label>
      <label>Window in days<input required name="windowDays" defaultValue={goal?.windowDays ?? 28} readOnly={locked} type="number" min={1} max={3650} /></label>
    </div>
    <label>Filters · optional<input name="filters" defaultValue={goal?.filters} readOnly={locked} placeholder="US desktop" /></label>
  </>;
}

export function GoalForm({ goal, citation, options, playOnly = false, onClose }: {
  goal?: Goal;
  citation?: Evidence;
  options?: { id: string; title: string }[];
  playOnly?: boolean;
  onClose?: () => void;
}) {
  const { save, busy, notice } = useSave();
  const router = useRouter();
  const [existing, setExisting] = useState(playOnly ? goal?.id : "");
  const [includePlay, setIncludePlay] = useState(Boolean(citation));
  const showPlay = Boolean(existing || includePlay);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const field = (key: string) => String(data.get(key) || "");
    const play = { title: field("play"), reason: field("reason"), tasks: lines(field("tasks")) };
    const saved = (id: string) => {
      if (onClose) { onClose(); router.refresh(); }
      else router.push("/goals/" + id);
    };
    if (existing) return save({ type: "play", goalId: existing, citation, play }, saved);
    const spec = {
      title: field("title"), primary: field("primary"), related: lines(field("related")),
      metric: field("metric"), source: field("source"), filters: field("filters"),
      direction: field("direction") as "higher" | "lower", target: Number(field("target")),
      windowDays: Number(field("windowDays")), deadline: field("deadline"),
    };
    if (goal) return save({ type: "edit", goalId: goal.id, goal: spec }, saved);
    save({ type: "create", goal: spec, citation, play: showPlay ? play : undefined }, saved);
  }

  return <form onSubmit={submit} className={s.form}>
    {options && options.length > 0 && <label>Goal<select value={existing} onChange={e => setExisting(e.target.value)}>
      <option value="">Create a new goal</option>
      {options.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
    </select></label>}
    {!existing && <GoalFields goal={goal} />}
    {!existing && !goal && <label className={s.check}>
      <input type="checkbox" checked={includePlay} onChange={e => setIncludePlay(e.target.checked)} /> Include a proposed play
    </label>}
    {showPlay && <>
      <label>Play name<input required name="play" placeholder="Add a product comparison" /></label>
      <label>Why this play?<textarea name="reason" rows={2} required /></label>
      <label>Tasks<textarea name="tasks" required rows={3} placeholder="One task per line" /></label>
      <small>The checklist starts after you approve the play.</small>
    </>}
    {notice}
    <div className={s.flex}>
      <button className={s.primary} disabled={busy}>{existing ? "Propose play" : goal ? "Save changes" : "Create goal"}</button>
      {onClose && <button type="button" className={s.button} onClick={onClose}>Cancel</button>}
    </div>
  </form>;
}

export function Review({ goalId, playId, changeId, outdated }: {
  goalId: string; playId?: string; changeId?: string; outdated?: boolean;
}) {
  const { save, busy, notice } = useSave();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  function decide(approve: boolean) {
    const choice = { goalId, approve, reason: approve ? undefined : reason };
    if (playId && changeId) save({ type: "changeDecision", playId, changeId, ...choice });
    else if (playId) save({ type: "playDecision", playId, ...choice });
    else save({ type: "goalDecision", ...choice });
  }
  return <div className={s.stack}>
    {outdated && <small>This checklist changed after the proposal. Reject it and request a revised proposal.</small>}
    {rejecting && <label>Reason for rejection · optional<input value={reason} onChange={e => setReason(e.target.value)} /></label>}
    <div className={s.flex}>
      {rejecting ? <>
        <button className={s.button} disabled={busy} onClick={() => decide(false)}>Confirm rejection</button>
        <button className={s.link} onClick={() => setRejecting(false)}>Cancel</button>
      </> : <>
        {!outdated && <button className={s.primary} disabled={busy} onClick={() => decide(true)}>
          <Check /> {changeId ? "Approve change" : playId ? "Approve play" : "Approve goal"}
        </button>}
        <button className={s.button} disabled={busy} onClick={() => setRejecting(true)}>Reject</button>
      </>}
    </div>
    {notice}
  </div>;
}

export function ChooseGoal({ matchKey, options, title, citation }: {
  matchKey: string;
  options: {id: string; title: string}[];
  title: string;
  citation: Evidence;
}) {
  const router = useRouter();
  const { save, busy, notice } = useSave();
  return <div className={s.card}>
    <div className={s.flex}><strong>{title}</strong><CitationButton citation={citation} /></div>
    <p>Several goals match. Choose one to review this recommendation.</p>
    <div className={s.flex}>{options.map(goal =>
      <button className={s.button} key={goal.id} disabled={busy}
        onClick={() => save({ type: "choose", key: matchKey, goalId: goal.id }, id => router.push("/goals/" + id))}>
        {goal.title}
      </button>)}</div>
    {notice}
  </div>;
}
