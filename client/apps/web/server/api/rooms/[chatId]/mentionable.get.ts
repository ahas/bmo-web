import { signedInUser } from "../../../utils/accounts";
import { roomMentionable } from "../../../utils/room-members";
import { requireReadableRoom } from "../../../utils/room-reach";

import type { RoomMentionable } from "#shared/types";

// Whom a room offers an @ in the input box (docs/web.md, the room screen's section on mentions): everyone the room's
// chat service lists and every account let into it, each by the name the room shows them by and the number the chat
// service knows them by, so a name picked is carried as a mention of that person. Read for whoever may read the room,
// each time the room opens.
export default defineEventHandler(async (event): Promise<RoomMentionable> => {
  const signed = await signedInUser(event);

  const chatId = requireChatId(event);

  await requireReadableRoom(event, chatId);

  return await roomMentionable(chatId, signed);
});
