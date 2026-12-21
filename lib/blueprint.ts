import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { subagents } from "../agents/molly/lib/subagents";
import { projectRoot } from "./paths";
import { scheduleSchema } from "./schedule";
import { watchlistArtifact } from "./watchlist";

const stepSchema = z
  .strictObject({
    agent: z.string().min(1),
    task: z.string().trim().min(1),
    options: z.record(z.string(), z.unknown()).default({}),
  })
  .superRefine((step, ctx) => {
    if (!Object.hasOwn(subagents, step.agent)) {
      ctx.addIssue({ code: "custom", path: ["agent"], message: "Unknown agent: " + step.agent });
      return;
    }
    const parsed = subagents[step.agent].options.safeParse(step.options);
    if (!parsed.success) ctx.addIssue({ code: "custom", path: ["options"], message: parsed.error.message });
  });

export const blueprintSchema = z.strictObject({
  name: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  version: z.int().positive(),
  input: z.literal(watchlistArtifact),
  lookbackHours: z.int().positive().default(24),
  schedule: scheduleSchema.optional(),
  steps: z.array(stepSchema).min(1),
  output: z.literal("report.md"),
});

export type Blueprint = z.infer<typeof blueprintSchema>;

export function blueprints() {
  const dir = resolve(projectRoot(), "blueprints");
  return readdirSync(dir)
    .filter((name) => name.endsWith(".yaml"))
    .sort()
    .map((file) => {
      const yaml = readFileSync(resolve(dir, file), "utf8");
      const plan = blueprintSchema.parse(parse(yaml));
      if (file !== plan.name + ".yaml") throw new Error("Blueprint name must match its filename: " + file);
      return { plan, yaml };
    });
}

export function blueprint(name: string) {
  const found = blueprints().find(({ plan }) => plan.name === name);
  if (!found) throw new Error("Unknown blueprint: " + name);
  return found;
}
