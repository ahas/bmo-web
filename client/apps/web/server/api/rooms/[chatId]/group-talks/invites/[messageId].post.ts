import { seatTaken, talkerOf, talkRoute, type SeatTaken } from "../../../../../utils/group-talks";

// An invitation into a talk of several taken up: the person seated in the talk it names.
export default defineEventHandler(async (event): Promise<SeatTaken> => {
  const { chatId, account, name, headers } = await talkerOf(event);
  const messageId = requireMessageId(event);

  return seatTaken(await talkRoute(`/rooms/${chatId}/live-invites/${messageId}/seats`, "POST", { body: { account, name }, headers }));
});
