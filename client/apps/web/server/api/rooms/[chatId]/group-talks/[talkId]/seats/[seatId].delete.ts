import { leaveSeats } from "../../../../../../utils/group-socket";
import { requireTalkNumber, talkerOf, talkRoute } from "../../../../../../utils/group-talks";

// The reader's own seat left. Their sockets are closed first, so none renews the seat into being again.
export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  const { chatId, account, headers } = await talkerOf(event);
  const talk = requireTalkNumber(event, "talkId");
  const seat = requireTalkNumber(event, "seatId");

  leaveSeats(chatId, String(account));
  await talkRoute(`/rooms/${chatId}/group-talks/${talk}/seats/${seat}`, "DELETE", { body: { account }, headers });

  return { ok: true };
});
