import { talkRoute } from "../../../utils/group-talks";
import { requireTalkToken } from "../../../utils/talk-links";

// A code the link's holder takes to their own server, which joins the talk by it. This server asks that server nothing.
export default defineEventHandler(async (event): Promise<{ code: string }> => await talkRoute(`/talk-links/${requireTalkToken(event)}/moves`, "POST", { body: {} }));
