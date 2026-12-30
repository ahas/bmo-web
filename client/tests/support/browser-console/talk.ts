// A talk of several as the receiver's and the speech service's stand-ins answer it (`../../browser/group-talk.test.ts`):
// behind one link, which lets one guest in until it is cancelled, and opened in one room by a signed-in person. A seat's
// sound comes back as another seat's with its voice bit set, so a page sees that its microphone reached here and that
// the sound arrived.

import { VOICED_FRAME } from "../../../apps/web/shared/live-talk";

import { RECORD_CHAT } from "./rooms";

import type { ServerWebSocket, WebSocketHandler } from "bun";

export const TALK_TOKEN = "5a".repeat(32);
const TALK = 5;
const SEAT = 3;
let cancelled = false;
// Each talk opened in the room takes a new id, since an ended one's sockets may stand a while yet.
let opened = 100;

const groupTalk = (talkId = TALK) => ({
  talkId,
  seats: [
    { seat: 1, name: "tester", supervisor: false, muted: false, mine: false },
    { seat: SEAT, name: "visitor", supervisor: false, muted: false, mine: true }
  ]
});

const seated = (talkId: number) => ({
  talk: "group-talk", seat: SEAT, secret: "seat-secret", account: 1, names: [], kept: 0, betweenLinesMs: 800,
  silenceMs: 300, patienceMs: 1200, groupTalk: groupTalk(talkId)
});

function roomAnswer(path: string, method: string): Response | null {
  const talks = `/rooms/${RECORD_CHAT}/group-talks`;

  if (!path.startsWith(talks)) return null;
  if (path === talks) return Response.json(method === "GET" ? { groupTalk: null, opens: true } : { seat: SEAT, groupTalk: groupTalk(++opened) });

  const rest = /^\/(\d+)\/(seats(\/\d+)?|invites)$/.exec(path.slice(talks.length));

  if (rest === null) return null;

  const talkId = Number(rest[1]);

  if (rest[2] === "seats") return Response.json(seated(talkId));
  if (rest[2] === "invites") return Response.json({ messageId: 1, link: null });

  return Response.json(method === "DELETE" ? {} : { groupTalk: groupTalk(talkId) });
}

export async function talkAnswer(path: string, request: Request): Promise<Response | null> {
  const method = request.method;

  // A seat changed is answered as it was sent.
  if (method === "PUT" && path.startsWith(`/rooms/${RECORD_CHAT}/group-talks/`)) {
    const sent = (await request.json()) as { muted?: boolean };
    const talk = groupTalk(opened);

    return Response.json({ groupTalk: { ...talk, seats: talk.seats.map((one) => (one.mine ? { ...one, ...sent } : one)) } });
  }

  const room = roomAnswer(path, method);

  if (room !== null) return room;

  if (new RegExp(`^/rooms/-?\\d+/group-talks/${TALK}/links/\\d+$`).test(path) && method === "DELETE") {
    cancelled = true;

    return Response.json({});
  }

  const link = `/talk-links/${TALK_TOKEN}`;

  if (!path.startsWith(link)) return null;
  if (cancelled) return Response.json({ code: "no-link", error: "The link lets nobody in" }, { status: 404 });
  if (path === link) return Response.json({ account: 1, roomId: 42, talkId: TALK });
  if (path === `${link}/seats`) return Response.json(seated(TALK));

  return path === `${link}/seats/${SEAT}` ? Response.json(method === "DELETE" ? {} : { groupTalk: groupTalk() }) : null;
}

// Where a seat's frame holds the seat that spoke and the frame's number, before its rate.
const SEAT_AT = 0;
const NUMBER_AT = 4;
let sent = 0;

/** The sockets of a talk: the speech service's hearing, which only takes what it is sent, and a seat's sound. */
export const talkSockets: WebSocketHandler<{ seat: boolean; heard: boolean }> = {
  message(socket: ServerWebSocket<{ seat: boolean; heard: boolean }>, message) {
    if (!socket.data.seat || typeof message === "string") return;

    if (!socket.data.heard) {
      socket.data.heard = true;
      socket.send(JSON.stringify({ seats: groupTalk().seats.map(({ seat, muted }) => ({ seat, muted })) }));
    }

    const frame = Buffer.from(message);

    frame.writeUInt32LE(1, SEAT_AT);
    frame.writeUInt32LE((VOICED_FRAME | ++sent) >>> 0, NUMBER_AT);
    socket.send(frame);
  }
};
