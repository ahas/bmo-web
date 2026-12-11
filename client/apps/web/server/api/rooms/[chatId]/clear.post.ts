import { wording } from "#shared/wording";

import { receiverRoute } from "../../../utils/receiver";
import { governsRoom } from "../../../utils/room-governance";
import { mayChangeRoom, requireReadableRoom } from "../../../utils/room-reach";

import type { RoomCleared } from "#shared/types";

// This room's messages and kept files cleared for everyone, the room, its members, its agents, its settings and every
// agent's session standing (docs/web.md, 「Clearing a room's record」). It is taken only of a room the reader governs as
// anyone does, which the console judges first and the receiver again; any other is refused 403 `not-room-leader`, said
// in the pack's sentence. A room with a round running is refused 409 `round-running`, said the same way.
export default defineEventHandler(async (event): Promise<RoomCleared> => {
  const signed = await signedInUser(event);
  const chatId = requireChatId(event);

  await requireReadableRoom(event, chatId);
  if (signed.id === null || !(await governsRoom(signed, chatId, await mayChangeRoom(event, chatId)))) throw fail(403, wording("room.error.not_room_leader"));

  const cleared = await receiverRoute<Partial<RoomCleared>>(`/rooms/${chatId}/messages?by=${signed.id}`, { method: "DELETE" }, { passStatus: [403, 409] });

  return { messages: cleared.messages ?? 0, files: cleared.files ?? 0 };
});
