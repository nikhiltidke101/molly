import { type Blueprint, scheduleLabel } from "@/agents/molly/blueprints";
import type { Run, StepTrace } from "@/db/runs";
import type { SourceCheck } from "@/agents/molly/trace";
import { windowLabel } from "@/agents/molly/reports";
import { blueprintName, dateTime, duration, runUrl } from "../../format";

export type WorkflowNode = {
  id: string;
  stage: "Trigger" | "Agent" | "Output";
  title: string;
  kind: string;
  description: string;
  stats: string;
  status: "success" | "warning" | "error" | "skipped" | "running" | "idle";
  edge?: string;
  detail: string;
  href?: string;
  action?: string;
};

export function matchesPlan(plan: Blueprint, run: Run) {
  return (
    run.blueprint === plan.name &&
    run.version === plan.version &&
    run.steps.length === plan.steps.length &&
    run.steps.every((step, i) => step.agent === plan.steps[i].agent)
  );
}

function stepStatus(run?: Run, step?: StepTrace): WorkflowNode["status"] {
  if (!run) return "idle";
  if (step?.error) return "error";
  if (step?.finishedAt != null || run.result) return "success";
  if (run.error) return step?.startedAt != null ? "error" : "skipped";
  return step?.startedAt != null ? "running" : "idle";
}

function artifactTitle(path: string) {
  return blueprintName(
    path
      .split("/")
      .pop()!
      .replace(/\.[^.]+$/, "")
      .replaceAll("_", "-"),
  );
}

function signals(n?: number) {
  if (n !== undefined) return n + (n === 1 ? " signal" : " signals");
}

function origin(run: Run) {
  if (run.trigger === "scheduled") return "Scheduled run";
  if (run.trigger === "direct") return "Direct run";
  if (typeof run.trigger === "object") return run.trigger.tool;
  return run.trigger === "dashboard" ? "Manual run" : "Run";
}

// The blueprint alone defines the path. Trace data only annotates existing nodes.
export function workflowNodes(
  plan: Blueprint,
  run?: Run,
  checks = new Map<number, SourceCheck[]>(),
): WorkflowNode[] {
  const schedule = plan.schedule && scheduleLabel(plan.schedule);
  const trace = run && runUrl(plan.name, run.id);
  const period = run?.result?.window
    ? windowLabel(run.result.window)
    : "Last " + plan.lookbackHours + " hours";
  const result = run?.result;
  const failedStep = run?.steps.some((step) => step.error);

  return [
    {
      id: "trigger",
      stage: "Trigger",
      title: schedule ?? "Manual run",
      kind: plan.schedule?.timezone ?? "On demand",
      description: run ? origin(run) : "Start the blueprint",
      stats: run ? dateTime(run.at) : "Ready to run",
      status: run ? "success" : "idle",
      detail: [
        schedule ?? "Run this blueprint on demand",
        run && origin(run) + " started " + dateTime(run.at),
      ]
        .filter(Boolean)
        .join(" · "),
      ...(schedule && { href: "/blueprint/" + plan.name + "?tab=schedule", action: "View schedule" }),
    },
    ...plan.steps.map((step, index): WorkflowNode => {
      const recorded = run?.steps[index];
      const sources = checks.get(index);
      const read = sources?.filter((source) =>
        source.outcomes.some((o) => !o.error && !o.unavailable),
      ).length;
      const status = stepStatus(run, recorded);
      const elapsed =
        recorded?.finishedAt != null && recorded.startedAt != null
          ? duration(recorded.finishedAt - recorded.startedAt)
          : undefined;
      const inspect = trace && sources?.length;
      return {
        id: "step-" + index,
        stage: "Agent",
        title: blueprintName(step.agent.replaceAll("_", "-")),
        kind: step.agent,
        description: sources?.length
          ? read + " of " + sources.length + " sources read"
          : "Step " + (index + 1),
        stats: [period, elapsed].filter(Boolean).join(" · "),
        status: status === "success" && sources?.length && read !== sources.length ? "warning" : status,
        edge: index === 0 ? run && "1 run" : signals(run?.steps[index - 1]?.signals),
        detail: [step.task, recorded?.error].filter(Boolean).join(" · "),
        href: inspect ? trace + "#sources-" + index : trace,
        action: inspect ? "Inspect sources" : "View trace",
      };
    }),
    {
      id: "output",
      stage: "Output",
      title: artifactTitle(plan.output),
      kind: plan.output,
      description: result ? "1 report saved" : "Blueprint output",
      stats: signals(result?.count) ?? (run?.error ? "No report saved" : "One per run"),
      status: result ? "success" : failedStep ? "skipped" : run?.error ? "error" : "idle",
      edge: signals(run?.steps.at(-1)?.signals),
      detail:
        run?.error ??
        (result
          ? plan.output + " saved in Reports · " + dateTime(run?.finishedAt ?? result.at)
          : "Save " + plan.output + " after all steps complete."),
      href: result ? "/reports/" + result.id : trace,
      action: result ? "View report" : "View trace",
    },
  ];
}
