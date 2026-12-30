import { defineEventHandler, defineWebSocket } from "h3";

import { GuestSocket } from "../../../utils/group-socket";

// A guest's seat in a talk of several, judged by the link and the seat cookie as it opens.
const seatOf = (peer: { context: Record<string, unknown> }): GuestSocket | null => (peer.context.talkSeat instanceof GuestSocket ? peer.context.talkSeat : null);

export default defineEventHandler({
  handler: () => {
    throw createError({ statusCode: 426, statusMessage: "Upgrade Required" });
  },
  websocket: defineWebSocket({
    open(peer) {
      const seat = new GuestSocket(peer);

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
