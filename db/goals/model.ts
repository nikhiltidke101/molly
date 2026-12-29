import { z } from "zod";

const text = z.string().trim().min(1).max(500);
const tasks = z.array(text).min(1).max(50).refine(
  (titles) => new Set(titles.map(normalize)).size === titles.length,
  "Use a different title for each task.",
);
const citation = z.strictObject({ versionId: text, locator: z.string().min(1).max(4096) });
const goalFields = {
  title: text,
  primary: text,
  related: z.array(text).max(50).default([]),
  metric: text,
  direction: z.enum(["higher", "lower"]),
  target: z.number().finite(),
  deadline: z.iso.date(),
  source: text,
  filters: z.string().trim().max(500).default(""),
  windowDays: z.number().int().positive().max(3650),
};
export const goalSpec = z.strictObject(goalFields).refine(
  ({ primary, related }) => new Set([primary, ...related].map(normalize)).size === related.length + 1,
  "Each subject must be unique within a goal.",
);
const playSpec = z.strictObject({ title: text, reason: z.string().trim().min(1).max(3000), tasks });
const checklist = z.array(z.strictObject({
  title: text, done: z.boolean(), priority: z.int().positive().max(50),
})).min(1).max(50).refine(list => tasks.safeParse(list.map(task => task.title)).success);
export const recommendationSchema = z.strictObject({
  agent: text,
  recommendationId: text,
  reportVersionId: text.optional(),
  citation,
  goal: goalSpec,
  play: playSpec,
  checklist: checklist.optional(),
  goalId: text.optional(),
  reconsider: text.optional(),
});
export type Recommendation = z.input<typeof recommendationSchema>;
export type Evidence = z.infer<typeof citation>;
export type GoalSpec = z.output<typeof goalSpec>;
export type PlaySpec = z.output<typeof playSpec>;
export type Origin = { reportVersionId?: string; agent: string; recommendationId: string; citation: Evidence; reconsider?: string };
type Proposal = {
  id: string;
  origin?: Origin;
  citation?: Evidence;
  rejection?: string;
};
export type Task = { title: string; done: boolean; priority: number };
export type TaskChange = Proposal & {
  status: "proposed" | "approved" | "rejected";
  reason: string;
  revision: number;
  before: Task[];
  after: Task[];
};
export type Play = Proposal & {
  title: string;
  reason: string;
  tasks: Task[];
  revision: number;
  status: "proposed" | "approved" | "in-progress" | "monitoring" | "rejected";
  changes: TaskChange[];
  completedAt?: number;
};
export type Observation = {
  value: number;
  end: string;
  citation?: Evidence;
  field?: string;
};
export type Activity = { at: number; message: string; by: string };
export type Goal = GoalSpec & Proposal & {
  status: "proposed" | "active" | "rejected";
  plays: Play[];
  observations: Observation[];
  activity: Activity[];
};
export type Match = { goalId?: string; playId?: string; changeId?: string; choices?: string[] };
export type GoalState = {
  goals: Goal[];
  matches: { key: string; result: Match; recommendation: Recommendation }[];
};

export function normalize(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function sameScope(a: GoalSpec, b: GoalSpec) {
  return normalize(a.primary) === normalize(b.primary) &&
    normalize(a.metric) === normalize(b.metric) &&
    normalize(a.source) === normalize(b.source) &&
    normalize(a.filters) === normalize(b.filters) &&
    a.direction === b.direction && a.windowDays === b.windowDays;
}

export function progress(goal: Goal) {
  const first = goal.observations[0]?.value;
  const current = goal.observations.at(-1)?.value;
  const delta = current !== undefined && goal.observations.length > 1 ? current - first : undefined;
  return {
    current,
    delta,
    percent: delta !== undefined && first !== 0 ? Number((delta * 100 / Math.abs(first)).toFixed(2)) : undefined,
    met: current === undefined ? undefined :
      goal.direction === "higher" ? current >= goal.target : current <= goal.target,
  };
}

export function pending(goal: Goal) {
  if (goal.status !== "active") return Number(goal.status === "proposed");
  return goal.plays.reduce((sum, play) =>
    sum + Number(play.status === "proposed") + play.changes.filter(c => c.status === "proposed").length, 0);
}

const decision = { approve: z.boolean(), reason: z.string().trim().max(500).optional() };
const goalId = text;
const playId = text;
export const commandSpec = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("create"), goal: goalSpec, citation: citation.optional(), play: playSpec.optional() }),
  z.strictObject({ type: z.literal("edit"), goalId, goal: goalSpec }),
  z.strictObject({ type: z.literal("play"), goalId, play: playSpec, citation: citation.optional() }),
  z.strictObject({ type: z.literal("goalDecision"), goalId, ...decision }),
  z.strictObject({ type: z.literal("playDecision"), goalId, playId, ...decision }),
  z.strictObject({ type: z.literal("changeDecision"), goalId, playId, changeId: text, ...decision }),
  z.strictObject({ type: z.literal("toggle"), goalId, playId, revision: z.int(), index: z.int().nonnegative(), done: z.boolean() }),
  z.strictObject({ type: z.literal("measure"), goalId, value: z.number().finite(), end: z.iso.date() }),
  z.strictObject({ type: z.literal("import"), goalId, citation, field: text, end: z.iso.date(), confirm: z.boolean() }),
  z.strictObject({ type: z.literal("choose"), goalId, key: z.string().min(1).max(2048) }),
]);
export type Command = z.input<typeof commandSpec>;
