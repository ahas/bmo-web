import { leaveGuestSeat } from "../../../utils/group-socket";
import { talkRoute } from "../../../utils/group-talks";
import { guestSeatIn, requireTalkToken, SEAT_SECRET_HEADER } from "../../../utils/talk-links";

// The guest's own seat left.
export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  const token = requireTalkToken(event);
  const held = guestSeatIn(event);

  if (held === null) throw createError({ statusCode: 403, statusMessage: "Forbidden" });

  leaveGuestSeat(token, held.seat);
  await talkRoute(`/talk-links/${token}/seats/${held.seat}`, "DELETE", { body: {}, headers: { [SEAT_SECRET_HEADER]: held.secret } });

  return { ok: true };
});
