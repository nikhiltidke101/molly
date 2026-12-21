import { defineAgent } from "eve";
import { chatgpt } from "eve/models/openai";

export default defineAgent({
  description:
    "Inspect the local watchlist or check competitors for recent releases and updates without publishing a report.",
  model: chatgpt("gpt-6-luna-fast"),
  reasoning: "high",
  defaultTools: false,
});
