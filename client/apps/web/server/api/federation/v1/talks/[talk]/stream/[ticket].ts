import { defineEventHandler, defineWebSocket } from "h3";

import { serverSocket } from "../../../../../../utils/federation";

// Another server's connection into a talk of several, with no sign-in: the receiver judges its one-time ticket.
export default defineEventHandler({
  handler: () => {
    throw createError({ statusCode: 426, statusMessage: "Upgrade Required" });
  },
  websocket: defineWebSocket(serverSocket)
});
