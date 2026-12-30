import { seatTaken, talkerOf, talkRoute, type SeatTaken } from "../../../../utils/group-talks";

// A talk of several opened in the room, its opener seated.
export default defineEventHandler(async (event): Promise<SeatTaken> => {
  const { chatId, account, name, headers } = await talkerOf(event);

  return seatTaken(await talkRoute(`/rooms/${chatId}/group-talks`, "POST", { body: { account, name }, headers }));
});
