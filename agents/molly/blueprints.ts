import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { Cron } from "croner";
import { projectRoot } from "./artifacts";
import monitor, { instructions, knowledge, tools } from "./subagents/competitor_monitor/agent";

export const subagents = {
  competitor_monitor: { model: monitor.model, instructions, knowledge, tools },
};

export const scheduleSchema = z.strictObject({
  daily: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm in 24-hour time"),
  timezone: z.string().refine((timeZone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone });
      return !timeZone.startsWith("+") && !timeZone.startsWith("-");
    } catch {
      return false;
    }
  }, "Use an IANA time zone such as Asia/Kolkata"),
});

export type BlueprintSchedule = z.infer<typeof scheduleSchema>;

export function dailyCron({ daily }: BlueprintSchedule) {
  const [hour, minute] = daily.split(":").map(Number);
  return `${minute} ${hour} * * *`;
}

export function scheduleLabel({ daily, timezone }: BlueprintSchedule) {
  const [hour, minute] = daily.split(":");
  const zone = timezone === "Asia/Kolkata" ? "IST" : timezone;
  return `Daily at ${Number(hour) % 12 || 12}:${minute} ${Number(hour) < 12 ? "AM" : "PM"} ${zone}`;
}

export function nextRun(schedule: BlueprintSchedule, now: number) {
  // Compute a time for the dashboard only. Eve owns the actual timer.
  const cron = new Cron(dailyCron(schedule), { timezone: schedule.timezone, paused: true });
  return cron.nextRun(new Date(now))!.getTime();
}

const stepSchema = z.strictObject({
  agent: z.string().refine((name) => Object.hasOwn(subagents, name), "Unknown agent"),
  task: z.string().trim().min(1),
});

export const blueprintSchema = z.strictObject({
  name: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  version: z.int().positive(),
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
