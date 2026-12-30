import { requireTalkNumber, talkerOf, talkRoute } from "../../../../../../utils/group-talks";

import type { GroupTalk } from "#shared/live-talk";

// A seat of the reader's own muted, deafened or heard, or a supervisor of theirs taken out of the talk and put back;
// the receiver refuses every other account's seat.
export default defineEventHandler(async (event): Promise<{ groupTalk: GroupTalk }> => {
  const { chatId, account, headers } = await talkerOf(event);
  const talk = requireTalkNumber(event, "talkId");
  const seat = requireTalkNumber(event, "seatId");
  const { muted, deafened, removed } = (await readBody<{ muted?: unknown; deafened?: unknown; removed?: unknown }>(event)) ?? {};
  const change = {
    ...(typeof muted === "boolean" ? { muted } : {}),
    ...(typeof deafened === "boolean" ? { deafened } : {}),
    ...(typeof removed === "boolean" ? { removed } : {})
  };

  return await talkRoute(`/rooms/${chatId}/group-talks/${talk}/seats/${seat}`, "PUT", { body: { account, ...change }, headers });
});
