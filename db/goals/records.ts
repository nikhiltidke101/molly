import { randomUUID } from "node:crypto";
import { normalize, sameScope, type Goal, type GoalState, type GoalSpec, type Play,
  type PlaySpec, type Evidence, type Origin, type Task, type Observation } from "./model";

export class GoalError extends Error {}

export function requireRecord<T>(value: T | undefined): T {
  if (!value) throw new GoalError("This record is unavailable. Reload and try again.");
  return value;
}

export function log(goal: Goal, message: string, by = "You") {
  goal.activity.unshift({ message, by, at: Date.now() });
}

export function newGoal(state: GoalState, spec: GoalSpec, citation?: Evidence, origin?: Origin) {
  const goal: Goal = {
    ...spec, id: randomUUID(), citation, origin, status: origin ? "proposed" : "active",
    activity: [], observations: [], plays: [],
  };
  state.goals.unshift(goal);
  log(goal, origin ? "Proposed goal" : "Created goal", origin?.agent);
  return goal;
}

export function editGoal(goal: Goal, input: GoalSpec) {
  if (goal.observations.length && !sameScope(goal, input)) {
    throw new GoalError("This goal already has measurements. Start a separate goal to change what is measured.");
  }
  if (goal.status !== "active") throw new GoalError("Only active goals can be edited.");
  const changed = Object.entries(input).filter(([field, value]) =>
    JSON.stringify(goal[field as keyof GoalSpec]) !== JSON.stringify(value));
  if (!changed.length) return;
  log(goal, "Updated " + changed.map(([key, value]) =>
    key + " from “" + goal[key as keyof GoalSpec] + "” to “" + value + "”").join(", "));
  Object.assign(goal, input);
}

export function newPlay(goal: Goal, spec: PlaySpec, citation?: Evidence, origin?: Origin) {
  const play: Play = {
    id: randomUUID(), title: spec.title, reason: spec.reason, status: "proposed",
    citation, origin, revision: 0, changes: [],
    tasks: spec.tasks.map((title, i) => ({ title, priority: i + 1, done: false })),
  };
  goal.plays.unshift(play);
  log(goal, "Suggested play · " + play.title, origin?.agent);
  return play;
}

export function proposeChange(goal: Goal, play: Play, after: Task[], origin: Origin, reason: string) {
  if (goal.status !== "active" || play.status === "rejected" || play.status === "proposed") {
    throw new GoalError("Task proposals need an approved play.");
  }
  const matches = (tasks: Task[]) => tasks.length === after.length && tasks.every((t, i) =>
    normalize(t.title) === normalize(after[i].title) && t.priority === after[i].priority && t.done === after[i].done);
  if (matches(play.tasks)) return;
  const prior = play.changes.find(c => c.revision === play.revision && matches(c.after));
  if (prior && (prior.status !== "rejected" || !origin.reconsider)) return prior.id;
  const id = randomUUID();
  play.changes.unshift({
    id, origin, citation: origin.citation, status: "proposed", revision: play.revision,
    before: structuredClone(play.tasks), after, reason,
  });
  log(goal, "Proposed a task change · " + play.title, origin.agent);
  return id;
}

function ensurePending(status: string, approve: boolean) {
  if (status === "proposed") return true;
  if (approve === (status === "approved" || status === "active")) return false;
  throw new GoalError("A different decision has already been recorded.");
}

export function decideGoal(goal: Goal, approve: boolean, reason?: string) {
  if (!ensurePending(goal.status, approve)) return;
  goal.status = approve ? "active" : "rejected";
  if (!approve) goal.rejection = reason;
  log(goal, approve ? "Approved goal" : "Rejected goal" + (reason ? " · " + reason : ""));
}

export function decidePlay(goal: Goal, play: Play, approve: boolean, reason?: string) {
  if (goal.status !== "active") throw new GoalError("Approve the goal first.");
  if (["in-progress", "monitoring"].includes(play.status) && approve) return;
  if (!ensurePending(play.status, approve)) return;
  play.status = approve ? "approved" : "rejected";
  if (!approve) play.rejection = reason;
  log(goal, (approve ? "Approved " : "Rejected ") + play.title + (!approve && reason ? " · " + reason : ""));
}

function ensureWritable(goal: Goal, play: Play, revision: number) {
  if (goal.status !== "active" || ["proposed", "rejected"].includes(play.status)) {
    throw new GoalError("Approve this play before changing its checklist.");
  }
  if (play.revision !== revision) throw new GoalError("The checklist changed. Review the latest version first.");
}

function advance(play: Play) {
  play.revision++;
  if (play.tasks.every(t => t.done)) {
    play.status = "monitoring";
    play.completedAt ??= Date.now();
  } else {
    if (play.status === "monitoring" || play.tasks.some(t => t.done)) play.status = "in-progress";
    delete play.completedAt;
  }
}

export function toggleTask(goal: Goal, play: Play, revision: number, index: number, done: boolean) {
  ensureWritable(goal, play, revision);
  const task = requireRecord(play.tasks[index]);
  if (task.done === done) return;
  task.done = done;
  advance(play);
  log(goal, (done ? "Completed " : "Reopened ") + task.title);
}

export function decideChange(goal: Goal, play: Play, changeId: string, approve: boolean, reason?: string) {
  const change = requireRecord(play.changes.find(c => c.id === changeId));
  if (!ensurePending(change.status, approve)) return;
  if (approve) {
    ensureWritable(goal, play, change.revision);
    play.tasks = structuredClone(change.after);
    advance(play);
  } else {
    change.rejection = reason;
  }
  change.status = approve ? "approved" : "rejected";
  log(goal, (approve ? "Applied" : "Rejected") + " task change · " + play.title + (!approve && reason ? " · " + reason : ""));
}

export function recordValue(goal: Goal, input: Observation) {
  if (goal.status !== "active") throw new GoalError("Only active goals accept measurements.");
  if (input.end > new Date().toISOString().slice(0, 10)) throw new GoalError("A measurement cannot be in the future.");
  const same = goal.observations.find(o => o.end === input.end);
  if (same) {
    if (same.value === input.value) return;
    throw new GoalError("A different value is already recorded for this date.");
  }
  if (input.citation && goal.observations.some(o =>
    o.citation?.versionId === input.citation?.versionId && o.citation?.locator === input.citation?.locator &&
    o.field === input.field)) throw new GoalError("This evidence was already imported.");
  goal.observations.push(input);
  goal.observations.sort((a, b) => a.end.localeCompare(b.end));
  log(goal, (input.citation ? "Imported " : "Recorded ") + input.value + " " + goal.metric + " · " + input.end);
}
