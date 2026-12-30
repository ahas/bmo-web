import { talkRoute } from "../../../utils/group-talks";
import { requireTalkToken } from "../../../utils/talk-links";

// Whether a talk link still lets a guest in, and whether the reader is signed in; nothing of the room it leads to.
export default defineEventHandler(async (event): Promise<{ signedIn: boolean }> => {
  await talkRoute(`/talk-links/${requireTalkToken(event)}`, "GET");

  const session = carriesSession(event) ? await getUserSession(event) : null;

  return { signedIn: session?.user !== undefined };
});
