import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Blueprint } from "../agents/molly/blueprints";

// Eve discovers one static module per timer. Generate them from the validated
// catalog so reusing an agent in another blueprint never reuses its schedule.
export function syncSchedules(plans: Blueprint[], dir: string) {
  mkdirSync(dir, { recursive: true });
  const stale = new Set(readdirSync(dir).filter((file) => file.endsWith(".ts")));
  for (const { name, schedule } of plans) {
    if (!schedule) continue;
    const file = name + ".ts";
    stale.delete(file);
    writeFileSync(
      join(dir, file),
      `// Generated from blueprints/${name}.yaml. Edit the blueprint to change this timer.
import { scheduledBlueprint } from "../../run";
export default scheduledBlueprint(${JSON.stringify(name)}, ${JSON.stringify(schedule)});
`,
    );
  }
  for (const file of stale) unlinkSync(join(dir, file));
}
