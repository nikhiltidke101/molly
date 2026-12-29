import { randomUUID } from "node:crypto";
import { isStepCount, streamText, type LanguageModel } from "ai";
import { defineSchedule } from "eve/schedules";
import { ArtifactError } from "./artifacts";
import {
  blueprint,
  blueprints,
  subagents,
  dailyCron,
  type Blueprint,
  type BlueprintSchedule,
} from "./blueprints";
import { reportWindow, summary, type Company, type Report, type ReportWindow } from "./reports";
import { saveChecks, saveReport, saveRun, type Run, type StepTrace } from "../../db/runs";
import type { SourceCheck, Trigger } from "./trace";

export type RunOptions = {
  id?: string;
  // The workspace owns publication. Persist each event before the next model turn.
  onRun?: (run: Run, checks: SourceCheck[]) => Promise<void>;
  read?: Parameters<typeof subagents.competitor_monitor.tools>[0]["read"];
  trigger?: Trigger;
  model?: LanguageModel;
};

export function scheduledBlueprint(name: string, schedule: BlueprintSchedule) {
  return defineSchedule({
    cron: dailyCron(schedule),
    timezone: schedule.timezone,
    async run() {
      const plan = blueprints().find((entry) => entry.plan.name === name)?.plan;
      // A removed or rescheduled blueprint must never run on a stale Eve timer.
      if (plan?.schedule?.daily !== schedule.daily || plan.schedule.timezone !== schedule.timezone) return;
      await runPlan(plan, { trigger: "scheduled" });
    },
  });
}

async function runStep(
  trace: StepTrace,
  task: string,
  run: Run,
  window: ReportWindow,
  checks: SourceCheck[],
  previous: string,
  final: boolean,
  options: RunOptions,
  persist: () => Promise<void>,
) {
  const name = trace.agent;
  if (!Object.hasOwn(subagents, name)) throw new Error("Unregistered agent");
  const agent = subagents[name as keyof typeof subagents];
  const model = options.model ?? agent.model;
  trace.model = typeof model === "string" ? model : model.modelId;
  let output: { markdown: string; companies: Company[] } | undefined;
  const tools = agent.tools({
    checks,
    window,
    pages: [],
    read: options.read,
    record(call, companies) {
      (trace.tools ??= []).push(call);
      if (companies && call.result) run.input = { companies, includeX: call.result.profiles > 0 };
    },
    publish: final
      ? (report) => {
          if (output) throw new ArtifactError("A report was already submitted.");
          output = report;
        }
      : undefined,
  });
  let failure: unknown;
  const result = streamText({
    model,
    instructions: agent.instructions,
    prompt: JSON.stringify({
      task,
      knowledge: agent.knowledge,
      window: {
        start: new Date(window.start).toISOString(),
        end: new Date(window.end).toISOString(),
      },
      output: final ? "report.md" : "Return a text handoff for the next agent.",
      previous: previous || undefined,
    }),
    tools,
    stopWhen: [() => !!output, isStepCount(24)],
    abortSignal: AbortSignal.timeout(10 * 60_000),
    maxRetries: 1,
    onError: ({ error }) => {
      failure = error;
    },
    onStepFinish: async () => {
      trace.turns = (trace.turns ?? 0) + 1;
      await persist();
    },
  });
  await result.consumeStream();
  if (failure) throw failure;
  if (final && !output) {
    const lastError = trace.tools?.findLast((call) => call.error)?.error;
    throw new ArtifactError(lastError ?? "Agent finished without submitting report.md via write_artifact.");
  }
  return { output, handoff: output ? "" : await result.text };
}

export async function runBlueprint(name: string, options?: RunOptions) {
  return runPlan(blueprint(name).plan, options);
}

export async function runPlan(plan: Blueprint, { trigger = "direct", ...services }: RunOptions = {}) {
  const run: Run = {
    id: services.id ?? randomUUID(),
    at: Date.now(),
    blueprint: plan.name,
    trigger,
    version: plan.version,
    steps: plan.steps.map(({ agent }) => ({ agent })),
  };
  // Missing a scheduled scan never changes what qualifies for the next daily briefing.
  const window = reportWindow(run.at);
  const history: SourceCheck[] = [];
  let checks: SourceCheck[] = [];
  async function persist() {
    if (services.onRun) await services.onRun(structuredClone(run), structuredClone([...history, ...checks]));
    else saveRun(run);
  }
  let previous = "";
  try {
    for (const [index, step] of plan.steps.entries()) {
      const trace = run.steps[index];
      trace.startedAt = Date.now();
      await persist();
      let result;
      try {
        result = await runStep(
          trace,
          step.task,
          run,
          window,
          checks,
          previous,
          index === plan.steps.length - 1,
          services,
          persist,
        );
      } catch (error) {
        trace.error =
          error instanceof ArtifactError
            ? error.message
            : "Agent failed. Check the model login and connection.";
        throw error;
      } finally {
        trace.finishedAt = Date.now();
        if (!services.onRun && checks.length) saveChecks(run.id, index, checks);
        history.push(...checks);
        checks = [];
      }
      if (!result.output) {
        previous = result.handoff;
        continue;
      }
      const { markdown, companies } = result.output;
      const report: Report = {
        id: run.id,
        at: run.at,
        version: run.version,
        window,
        companies,
        title: markdown.match(/^#\s+(.+)$/m)?.[1],
        agents: run.steps.map((s) => s.agent),
      };
      trace.signals = summary(report).count;
      if (services.onRun) await persist();
      else saveReport(run, report, markdown);
      return { report, markdown };
    }
    throw new ArtifactError("The blueprint did not produce a report.");
  } catch (error) {
    run.error = run.steps.find((step) => step.error)?.error ?? "Could not save the report.";
    run.finishedAt = Date.now();
    await persist();
    throw error;
  }
}
