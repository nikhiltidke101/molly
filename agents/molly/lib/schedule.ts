import { defineSchedule } from "eve/schedules";
import { blueprints } from "../../../lib/blueprint";
import { runPlan } from "../../../lib/runner";
import { dailyCron, type BlueprintSchedule } from "../../../lib/schedule";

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
