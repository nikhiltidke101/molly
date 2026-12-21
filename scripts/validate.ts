import { blueprints } from "../lib/blueprint";
import { scheduleLabel } from "../lib/schedule";
import { syncSchedules } from "./schedules";

const catalog = blueprints();
if (!catalog.length) throw new Error("No blueprints found");
for (const { plan } of catalog) {
  const steps = plan.steps.map((step) => step.agent).join(" → ");
  const timing = plan.schedule ? scheduleLabel(plan.schedule) : "Manual only";
  console.log(`✓ ${plan.name}@${plan.version} · ${steps} → ${plan.output} · ${timing}`);
}
if (process.argv.includes("--schedules")) {
  syncSchedules(
    catalog.map(({ plan }) => plan),
    "agents/molly/schedules/generated",
  );
}
