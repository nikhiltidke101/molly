"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ArrowUpRight, CalendarDays, Pencil, Plus, Target } from "lucide-react";
import { CitationButton } from "@/app/store/citation";
import type { Goal, Play, Recommendation, Task } from "@/db/goals/model";
import { GoalForm, Review, useSave } from "./forms";
import { Measurement, Metric, type Files } from "./measurement";
import s from "./goals.module.css";

function TaskList({ title, tasks }: { title: string; tasks: Task[] }) {
  return <div>
    <strong>{title}</strong>
    <ol>{tasks.map((t,i) => <li key={i}>{t.title} · P{t.priority} · {t.done ? "Done" : "Open"}</li>)}</ol>
  </div>;
}

function Checklist({ goal, play }: { goal: Goal; play: Play }) {
  const { save, busy, notice } = useSave();
  const editable = goal.status === "active" && !["proposed", "rejected"].includes(play.status);
  const review = { goalId: goal.id, playId: play.id };
  const firstFullWindow = play.completedAt && new Date(play.completedAt + goal.windowDays * 86400000).toISOString().slice(0, 10);
  const result = firstFullWindow && goal.observations.find(o => o.end >= firstFullWindow);
  return <article className={s.card} id={"play-" + play.id}>
    <div className={s.row}><h3>{play.title}</h3><span className={play.status === "proposed" ? s.pending : s.badge}>
      {play.status.replace("-", " ")}
    </span></div>
    <p>{play.reason}</p>
    {play.origin?.reconsider && <p>New evidence · {play.origin.reconsider}</p>}
    <div className={s.flex}>
      <small>{play.origin?.agent ?? "You"} · {play.status === "proposed" ? "Draft checklist" :
        play.tasks.filter(t => t.done).length + " of " + play.tasks.length + " complete"}</small>
      {play.citation && <CitationButton citation={play.citation} />}
    </div>
    {play.tasks.map((task,index) => <label key={index} className={s.check}>
      <input type="checkbox" disabled={busy || !editable} checked={task.done}
        onChange={e => save({ type: "toggle", ...review, revision: play.revision, index, done: e.target.checked })} />
      <span>{task.title}</span><small>P{task.priority}</small>
    </label>)}
    {notice}
    {play.rejection && <p>Rejected · {play.rejection}</p>}
    {play.status === "proposed" && goal.status === "active" && <Review {...review} />}
    {play.status === "monitoring" && <p>{result
      ? "First full window after completion · " + result.value + " " + goal.metric + " through " + result.end
      : "Awaiting a full measurement window ending on or after " + firstFullWindow}</p>}
    {play.changes.map(change => {
      const outdated = change.revision !== play.revision;
      return <section className={s.callout} key={change.id}>
        <div className={s.row}><strong>Task change · {change.status}</strong>
          {change.citation && <CitationButton citation={change.citation} />}</div>
        <p>{change.reason}</p>
        {change.origin?.reconsider && <p>New evidence · {change.origin.reconsider}</p>}
        {change.rejection && <p>Rejected · {change.rejection}</p>}
        <div className={s.fields}>
          <TaskList title="Before" tasks={change.before} />
          <TaskList title="Proposed" tasks={change.after} />
        </div>
        {change.status === "proposed" && <Review {...review} changeId={change.id} outdated={outdated} />}
      </section>;
    })}
  </article>;
}

export function Detail({ goal, files, reports }: { goal: Goal; files: Files; reports: Recommendation[] }) {
  const [tab, setTab] = useState("Plays");
  const [mode, setMode] = useState<"edit" | "play" | "measure">();
  const close = () => setMode(undefined);
  const active = goal.status === "active";
  return <div className={s.page}>
    <div className={s.row}>
      <Link className={s.link} href="/goals"><ArrowLeft /> Goals</Link>
      {active && <div className={s.flex}>
        <button className={s.button} onClick={() => setMode("edit")}><Pencil /> Edit goal</button>
        <button className={s.primary} onClick={() => setMode("measure")}><Plus /> Add measurement</button>
      </div>}
    </div>
    <div className={s.stack}>
      <div className={s.flex}><span className={s.icon}><Target /></span><h1>{goal.title}</h1></div>
      <div className={s.flex}><span className={s.badge}>{goal.status}</span>{goal.primary}
        <small><CalendarDays /> Review {goal.deadline}</small>
        {goal.citation && <CitationButton citation={goal.citation} />}
      </div>
      {goal.origin?.reconsider && <p>New evidence · {goal.origin.reconsider}</p>}
      {goal.rejection && <p>Rejected · {goal.rejection}</p>}
    </div>
    {active && mode === "edit" && <GoalForm goal={goal} onClose={close} />}
    {active && mode === "measure" && <Measurement goal={goal} files={files} close={close} />}
    <Metric goal={goal} />
    {goal.status === "proposed" && <div className={s.callout}>
      <strong>{goal.origin?.agent} proposed this goal</strong>
      <p>Approving it activates the goal. Each play has its own review.</p>
      <Review goalId={goal.id} />
    </div>}
    <div className={s.tabs} role="group" aria-label="Goal sections">
      {["Plays", "Subjects", "Evidence", "Activity"].map(title =>
        <button key={title} aria-pressed={title === tab} onClick={() => { setTab(title); close(); }}>{title}</button>)}
    </div>
    {tab === "Plays" && <>
      <div className={s.row}><h2>Plays · {goal.plays.length}</h2>
        {active && <button className={s.button} onClick={() => setMode("play")}><Plus /> New play</button>}
      </div>
      {active && mode === "play" && <GoalForm goal={goal} playOnly onClose={close} />}
      {goal.plays.map(play => <Checklist key={play.id} goal={goal} play={play} />)}
      {!goal.plays.length && <p>A play is one approach to reaching this goal. Start with a report or propose your own checklist.</p>}
    </>}
    {tab === "Subjects" && <div className={s.card}>
      <strong>{goal.primary} · Primary</strong>
      <p>Only this subject’s measurements count toward your target.</p>
      {goal.related.map(item => <div key={item}>{item} · Related</div>)}
      {active && <button className={s.button} onClick={() => setMode("edit")}>Edit subjects</button>}
    </div>}
    {tab === "Evidence" && <div className={s.card}>
      <h2>Measurements</h2>
      {!goal.observations.length && <p>No values recorded yet.</p>}
      {goal.observations.toReversed().map(o => <div key={o.end} className={s.row}>
        <span>{o.end} · {o.value} {goal.metric}</span>
        {o.citation ? <CitationButton citation={o.citation}>{o.field} · Source</CitationButton> : <small>Entered manually</small>}
      </div>)}
      <h2>Recommendations</h2>
      {goal.citation && <CitationButton citation={goal.citation}>{goal.title}</CitationButton>}
      {goal.plays.map(p => p.citation && <CitationButton key={p.id} citation={p.citation}>{p.title}</CitationButton>)}
      {reports.map((r, i) => <div key={i} className={s.row}>
        <CitationButton citation={r.citation}>{r.play.title}</CitationButton>
        {r.reportVersionId && <Link className={s.link} href={"/store/" + encodeURIComponent(r.reportVersionId)}>Open report <ArrowUpRight /></Link>}
      </div>)}
      {!reports.length && !goal.citation && !goal.plays.some(p => p.citation) && <p>No linked reports yet.</p>}
    </div>}
    {tab === "Activity" && <div className={s.card}>
      {goal.activity.map((event, i) => <div key={i}>
        <strong>{event.message}</strong>
        <small>{event.by} · {new Date(event.at).toISOString().replace("T", " ").slice(0, 16)} UTC</small>
      </div>)}
    </div>}
  </div>;
}
