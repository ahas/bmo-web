import { requireTalkNumber, talkerOf, talkRoute } from "../../../../../../utils/group-talks";

// A link closed by its maker.
export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  const { chatId, account, headers } = await talkerOf(event);
  const talk = requireTalkNumber(event, "talkId");
  const link = requireTalkNumber(event, "linkId");

  await talkRoute(`/rooms/${chatId}/group-talks/${talk}/links/${link}`, "DELETE", { body: { account }, headers });

  return { ok: true };
});
