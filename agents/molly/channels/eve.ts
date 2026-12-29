import { eveChannel } from "eve/channels/eve";
import { isOwner } from "../../../lib/session";

export default eveChannel({
  auth: [async request => (await isOwner(request.headers)) ?
    { authenticator:"molly", principalId:"owner", principalType:"user" as const } : null],
});
