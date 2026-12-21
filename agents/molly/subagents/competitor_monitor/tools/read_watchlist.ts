import { defineTool } from "eve/tools";
import { z } from "zod";
import { loadWatchlist } from "../../../../../lib/watchlist";

// The local agent and Eve share the same no-argument tool implementation.
export const readWatchlist = {
  description: "Read the local watchlist artifact and return every company, public page and X handle.",
  inputSchema: z.strictObject({}),
  execute: loadWatchlist,
};

export default defineTool(readWatchlist);
