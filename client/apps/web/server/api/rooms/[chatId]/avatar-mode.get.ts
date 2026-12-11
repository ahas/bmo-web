import { roomAvatarMode } from "../../../utils/receiver";
import { requireReadableRoom } from "../../../utils/room-reach";

import type { RoomAvatarMode } from "#shared/types";

// A room's avatar mode, read as the room information opens for whoever governs the room (docs/web.md, the room
// information's avatar mode): the receiver's switch, and whether a chat service carries the room at all.
export default defineEventHandler(async (event): Promise<RoomAvatarMode> => {
  await requireUserSession(event);

  const chatId = requireChatId(event);

  await requireReadableRoom(event, chatId);

  return await roomAvatarMode(chatId);
});
