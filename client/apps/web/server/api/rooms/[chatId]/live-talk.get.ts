import { talkHeld } from "../../../utils/live-socket";
import { requireReadableRoom } from "../../../utils/room-reach";

// Whether the signed-in account holds a live talk in the room, on this device or another, and the server's clock
// (docs/web.md, 「Live talk」).
export default defineEventHandler(async (event): Promise<{ on: boolean; at: number }> => {
  const asked = Date.now();
  const signed = await signedInUser(event);
  const chatId = requireChatId(event);

  await requireReadableRoom(event, chatId);

  const on = signed.id !== null && talkHeld(chatId, String(signed.id));

  // Midway between the asking and the answering, as the asker sets it against the middle of its round trip.
  return { on, at: Math.round((asked + Date.now()) / 2) };
});
