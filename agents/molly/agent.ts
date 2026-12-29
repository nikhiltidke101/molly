import { defineAgent } from "eve";
import { model } from "../../lib/model";

export default defineAgent({
  model,
  reasoning: "high",
  defaultTools: false,
});
