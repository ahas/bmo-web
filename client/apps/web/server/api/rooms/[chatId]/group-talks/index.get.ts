import { talkRoute } from "../../../../utils/group-talks";
import { requireReadableRoom } from "../../../../utils/room-reach";

import type { GroupTalk } from "#shared/live-talk";

// The room's open talk of several, else whether the reader could open one (docs/web.md, 「The talk of several」).
export default defineEventHandler(async (event): Promise<{ groupTalk: GroupTalk | null; opens: boolean }> => {
  const signed = await signedInUser(event);
  const chatId = requireChatId(event);

  await requireReadableRoom(event, chatId);

  if (signed.id === null) return { groupTalk: null, opens: false };

  return await talkRoute(`/rooms/${chatId}/group-talks?account=${signed.id}`, "GET");
});
