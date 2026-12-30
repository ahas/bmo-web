import { requireTalkNumber, talkerOf, talkRoute } from "../../../../../utils/group-talks";

// A link guests join the talk by, its token told this once.
export default defineEventHandler(async (event): Promise<{ linkId: number; token: string }> => {
  const { chatId, account, headers } = await talkerOf(event);
  const talk = requireTalkNumber(event, "talkId");

  return await talkRoute(`/rooms/${chatId}/group-talks/${talk}/links`, "POST", { body: { account }, headers });
});
