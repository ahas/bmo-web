import { mayTalk } from "../../../utils/live-socket";
import { speakerOf } from "../../../utils/console-rooms";
import { seatTaken, talkRoute, type SeatTaken } from "../../../utils/group-talks";
import { guestSeatIn, keepGuestSeat, requireTalkToken, SEAT_SECRET_HEADER } from "../../../utils/talk-links";

import type { H3Event } from "h3";

type Seating = SeatTaken & ({ as: "guest" } | { as: "member"; chatId: number });

// The talk joined by a link (docs/web.md, 「The talk of several」): a signed-in person of the room sits by their own
// account, anyone else as a guest under the name they write.
export default defineEventHandler(async (event): Promise<Seating> => {
  const token = requireTalkToken(event);
  const { roomId, talkId } = await talkRoute<{ roomId: number; talkId: number }>(`/talk-links/${token}`, "GET");
  const member = await asMember(event, roomId, talkId);

  if (member !== null) return member;

  const body = await readBody<{ name?: unknown }>(event);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const held = guestSeatIn(event);
  const sat = await talkRoute<SeatTaken & { secret: string }>(`/talk-links/${token}/seats`, "POST", {
    body: { name },
    headers: held === null ? {} : { [SEAT_SECRET_HEADER]: held.secret }
  });

  keepGuestSeat(event, token, { seat: sat.seat, secret: sat.secret, name });

  return { as: "guest", ...seatTaken(sat) };
});

async function asMember(event: H3Event, chatId: number, talk: number): Promise<Seating | null> {
  if (!carriesSession(event) || (await getUserSession(event)).user === undefined) return null;

  const signed = await signedInUser(event);

  if (signed.id === null || !(await mayTalk(signed, chatId))) return null;

  const speaker = await speakerOf(signed);

  try {
    const seated = await talkRoute<SeatTaken>(`/rooms/${chatId}/group-talks/${talk}/seats`, "POST", { body: { account: Number(speaker.account), name: speaker.name } });

    return { as: "member", chatId, ...seatTaken(seated) };
  } catch (error) {
    // No person of the room, so a guest like anyone else with the link.
    if ((error as { statusCode?: number } | null)?.statusCode === 403) return null;

    throw error;
  }
}
