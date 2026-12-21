import { existsSync } from "node:fs";
import { resolve } from "node:path";

// The dashboard, Molly and its subagents share one catalog and database.
export function projectRoot() {
  let dir = process.cwd();
  for (let depth = 0; depth <= 4; depth++) {
    if (existsSync(resolve(dir, "blueprints"))) return dir;
    dir = resolve(dir, "..");
  }
  throw new Error("Start Molly from the project root or its agents directory.");
}
