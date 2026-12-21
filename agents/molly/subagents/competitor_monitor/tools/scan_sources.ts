import { defineTool } from "eve/tools";
import { z } from "zod";
import { monitor } from "../lib/monitor";

export default defineTool({
  description:
    "Check the full watchlist for releases and updates in the last 24 hours without saving a report.",
  inputSchema: z.strictObject({}),
  async execute() {
    return monitor();
  },
});
