import { speakerOf } from "./console-rooms";
import { ownerHeaders } from "./owner-key";
import { MESSAGE_IDS, receiverRoute } from "./receiver";
import { requireWritableRoom } from "./room-reach";

import type { GroupTalk } from "#shared/live-talk";
import type { H3Event } from "h3";

// A talk of several as the console asks the receiver of it (docs/web.md, 「The talk of several」). The published
// client carries none of these routes (docs/boundary.md, 「Gaps the console meets」).

/** The receiver's refusals of a talk of several, each with the pack's sentence. */
export const GROUP_TALK_CODES: Readonly<Record<string, string>> = {
  "not-room-person": "room.error.talk_not_in_room",
  "talk-standing": "room.error.talk_standing",
  "talk-alone": "room.error.talk_alone",
  "group-talk-open": "room.error.talk_open",
  "no-talk": "room.error.talk_over",
  "no-seat": "room.error.talk_no_seat",
  "not-own-seat": "room.error.talk_not_own_seat",
  "not-seated": "room.error.talk_not_seated",
  "no-link": "room.error.talk_no_link",
  "talk-full": "room.error.talk_full",
  "bad-name": "room.error.talk_bad_name",
  "no-move": "room.error.talk_no_move"
};

/** One call on a talk of several, its refusals keeping their status and said in the pack's words. */
export async function talkRoute<T>(path: string, method: "GET" | "POST" | "PUT" | "DELETE", sent: { body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  return await receiverRoute<T>(path, { method, ...sent }, { passStatus: [400, 403, 404, 409], codes: GROUP_TALK_CODES, exactIds: MESSAGE_IDS });
}

/** The signed-in person in a room they may change, as the receiver is told of them. */
export async function talkerOf(event: H3Event): Promise<{ chatId: number; account: number; name: string; headers: Record<string, string> }> {
  const signed = await signedInUser(event);
  const chatId = requireChatId(event);

  await requireWritableRoom(event, chatId);

  const speaker = await speakerOf(signed);

  return { chatId, account: Number(speaker.account), name: speaker.name, headers: ownerHeaders(signed) };
}

/** A number a route's path names a talk, a seat or a link by; anything else answers as if nothing stood there. */
export function requireTalkNumber(event: H3Event, name: "talkId" | "seatId" | "linkId"): number {
  const raw = getRouterParam(event, name) ?? "";

  if (!/^\d{1,15}$/.test(raw)) throw createError({ statusCode: 404, statusMessage: "Not Found" });

  return Number(raw);
}

/** What a seating answers the browser: nothing of the name its parts are posted under, which this server posts. */
export interface SeatTaken {
  seat: number;
  groupTalk: GroupTalk;
}

export const seatTaken = ({ seat, groupTalk }: SeatTaken): SeatTaken => ({ seat, groupTalk });
