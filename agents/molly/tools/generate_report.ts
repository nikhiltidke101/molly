import { defineTool } from "eve/tools";
import { z } from "zod";
import { runBlueprint } from "../../../lib/runner";

export default defineTool({
  description:
    "Run a complete Molly blueprint and save its final report. Defaults to the competitor monitor.",
  inputSchema: z.strictObject({ blueprint: z.string().optional() }),
  async execute({ blueprint = "competitor-monitor" }) {
    const { report, markdown } = await runBlueprint(blueprint, {
      trigger: { tool: "generate_report" },
    });
    return { reportId: report.id, report: markdown };
  },
});
