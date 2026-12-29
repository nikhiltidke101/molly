import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { applyCommand, type Command, type Recommendation } from "../db/goals";
import { saveItem } from "../lib/store";

export const goal = {
  title: "Increase visits", primary: "/support", related: ["/pricing"],
  metric: "clicks", target: 1250, deadline: "2030-03-31", direction: "higher",
  source: "GSC", windowDays: 28, filters: "US",
} satisfies Recommendation["goal"];

export const play = { title: "Update the page", reason: "Address a competitor release", tasks: ["Review copy"] };
export const owner = (input: Command) => applyCommand("owner", input);

export function isolate(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "molly-goals-"));
  process.env.MOLLY_DATA_DIR = dir;
  delete process.env.VERCEL;
  delete process.env.DATABASE_URL;
  t.after(() => rmSync(dir, { force: true, recursive: true }));
}

export async function recommendation(): Promise<Recommendation> {
  const report = await saveItem({ name: "Week 1", kind: "report", text: "# Review\n\nReview copy", format: "md" });
  return {
    agent: "content_strategist", recommendationId: "r1", reportVersionId: report.versionId,
    citation: { versionId: report.versionId, locator: "md:2" }, goal, play,
  };
}
