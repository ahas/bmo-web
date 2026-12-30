// A talk of several behind one link, as the receiver's and the speech service's stand-ins answer it
// (`../../browser/group-talk.test.ts`): the link lets one guest in until it is cancelled, and the guest's seat is
// marked as speaking once its sound arrives, so a page sees that its microphone reached here.

import type { ServerWebSocket, WebSocketHandler } from "bun";

export const TALK_TOKEN = "5a".repeat(32);
const TALK = 5;
const SEAT = 3;
let cancelled = false;

const groupTalk = () => ({
  talkId: TALK,
  seats: [
    { seat: 1, name: "tester", supervisor: false, muted: false, mine: false },
    { seat: SEAT, name: "visitor", supervisor: false, muted: false, mine: true }
  ]
});

export function talkAnswer(path: string, method: string): Response | null {
  if (new RegExp(`^/rooms/-?\\d+/group-talks/${TALK}/links/\\d+$`).test(path) && method === "DELETE") {
    cancelled = true;

    return Response.json({});
  }

  const link = `/talk-links/${TALK_TOKEN}`;

  if (!path.startsWith(link)) return null;
  if (cancelled) return Response.json({ code: "no-link", error: "The link lets nobody in" }, { status: 404 });
  if (path === link) return Response.json({ account: 1, roomId: 42, talkId: TALK });
  if (path === `${link}/seats`) {
    return Response.json({
      talk: "group-talk", seat: SEAT, secret: "seat-secret", account: 1, names: [], kept: 0, betweenLinesMs: 800,
      silenceMs: 300, patienceMs: 1200, groupTalk: groupTalk()
    });
  }

  return path === `${link}/seats/${SEAT}` ? Response.json(method === "DELETE" ? {} : { groupTalk: groupTalk() }) : null;
}

/** The sockets of a talk: the speech service's hearing, which only takes what it is sent, and a seat's sound. */
export const talkSockets: WebSocketHandler<{ seat: boolean; heard: boolean }> = {
  message(socket: ServerWebSocket<{ seat: boolean; heard: boolean }>, message) {
    if (!socket.data.seat || socket.data.heard || typeof message === "string") return;

    socket.data.heard = true;
    socket.send(JSON.stringify({ seats: groupTalk().seats.map(({ seat, muted }) => ({ seat, muted })), speaking: [SEAT] }));
  }
};
