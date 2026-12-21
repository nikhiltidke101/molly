import { randomUUID } from "node:crypto";
import { subagents, type PageReader } from "../agents/molly/lib/subagents";
import { blueprint, type Blueprint } from "./blueprint";
import { summary, type Report } from "./report";
import {
  lastSuccessEnd,
  recordSuccess,
  reportHistory,
  saveChecks,
  saveReport,
  saveRun,
  type Run,
} from "./store";
import type { SourceCheck, Trigger } from "./trace";
import { WatchlistError } from "./watchlist";
import { catchUpWindow } from "./window";

type RunOptions = { read?: PageReader; trigger?: Trigger };

export async function runBlueprint(name: string, options?: RunOptions) {
  return runPlan(blueprint(name).plan, options);
}

// Run each declared step once, in order. Only the final findings become a report.
export async function runPlan(plan: Blueprint, { read, trigger = "direct" }: RunOptions = {}) {
  const run: Run = {
    id: randomUUID(),
    at: Date.now(),
    blueprint: plan.name,
    trigger,
    version: plan.version,
    steps: plan.steps.map(({ agent }) => ({ agent })),
  };
  // Catch up from the last successful run instead of assuming a daily machine.
  const window = catchUpWindow(lastSuccessEnd(plan.name), run.at, plan.lookbackHours);
  const report: Report = {
    window,
    id: run.id,
    at: run.at,
    version: run.version,
    agents: run.steps.map(({ agent }) => agent),
    companies: [],
  };
  try {
    const history = reportHistory(plan.name);
    for (const [index, step] of plan.steps.entries()) {
      const trace = run.steps[index];
      const checks: SourceCheck[] = [];
      trace.startedAt = Date.now();
      saveRun(run);
      try {
        report.companies = await subagents[step.agent].run({
          task: step.task,
          recordTool(call, companies) {
            (trace.tools ??= []).push(call);
            if (companies && call.result) run.input = { companies, includeX: call.result.profiles > 0 };
            saveRun(run);
          },
          window,
          history,
          previous: report.companies,
          options: step.options,
          checks,
          read,
        });
        trace.signals = summary(report).count;
      } catch (error) {
        trace.error = error instanceof WatchlistError ? error.message : "Agent failed";
        throw error;
      } finally {
        trace.finishedAt = Date.now();
        if (checks.length) saveChecks(run.id, index, checks);
      }
    }
    const document = saveReport(run, report);
    recordSuccess(plan.name, window.end);
    return { report, markdown: document };
  } catch (error) {
    const failed = run.steps.find((step) => step.error);
    run.error =
      error instanceof WatchlistError
        ? error.message
        : failed
          ? failed.agent + " failed."
          : "Could not load or save report data.";
    run.finishedAt = Date.now();
    saveRun(run);
    throw error;
  }
}
