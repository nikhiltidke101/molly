import { defineTool } from "eve/tools";
import { requestSchema } from "../../../lib/contracts";

// The channel can prepare a proposal. Only an authenticated owner action can dispatch it.
export default defineTool({
  description:"Propose a specialist run for the owner to review in Chat. This does not start work.",
  inputSchema:requestSchema,
  async execute(request){return {requiresOwnerApproval:true,request}}
});
