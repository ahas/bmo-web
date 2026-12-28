import { receiverRoute } from "../../../../../utils/receiver";
import { requireReadableRoom } from "../../../../../utils/room-reach";

import type { WordTimes } from "#shared/word-marks";

// When each word of a spoken message is said (the receiver's `docs/api.md`, 「Messages」). The published client carries
// no route for it. Where the receiver has none to give the answer is null, and the screen fills the words evenly.
export default defineEventHandler(async (event): Promise<WordTimes> => {
  await requireUserSession(event);

  const chatId = requireChatId(event);

  await requireReadableRoom(event, chatId);

  const messageId = requireMessageId(event);

  try {
    return await receiverRoute<WordTimes>(`/rooms/${chatId}/messages/${messageId}/word-times`);
  } catch (error) {
    console.warn("word times:", error);

    return { marks: null };
  }
});
