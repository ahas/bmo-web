import { talkRoute } from "../../../utils/group-talks";
import { guestSeatIn, requireTalkToken, SEAT_SECRET_HEADER } from "../../../utils/talk-links";

import type { GroupTalk } from "#shared/live-talk";

// The guest's own seat muted or heard again, the seat their cookie holds and no other.
export default defineEventHandler(async (event): Promise<{ groupTalk: GroupTalk }> => {
  const token = requireTalkToken(event);
  const held = guestSeatIn(event);

  if (held === null) throw createError({ statusCode: 403, statusMessage: "Forbidden" });

  const body = await readBody<{ muted?: unknown }>(event);

  return await talkRoute(`/talk-links/${token}/seats/${held.seat}`, "PUT", {
    body: typeof body?.muted === "boolean" ? { muted: body.muted } : {},
    headers: { [SEAT_SECRET_HEADER]: held.secret }
  });
});
