import { defineEventHandler, defineWebSocket } from "h3";

import { MemberSocket } from "../../../utils/group-socket";

// One person's seat in a talk of several (docs/web.md, 「The talk of several」): sign-in and the room are judged as it
// opens.
const seatOf = (peer: { context: Record<string, unknown> }): MemberSocket | null => (peer.context.talkSeat instanceof MemberSocket ? peer.context.talkSeat : null);

export default defineEventHandler({
  handler: () => {
    throw createError({ statusCode: 426, statusMessage: "Upgrade Required" });
  },
  websocket: defineWebSocket({
    open(peer) {
      const seat = new MemberSocket(peer);

      peer.context.talkSeat = seat;
      void seat.open(peer.request);
    },
    message(peer, message) {
      seatOf(peer)?.message(message.rawData as string | Uint8Array);
    },
    close(peer, details) {
      void seatOf(peer)?.close(details.code);
    }
  })
});
