import { requireTalkNumber, talkerOf, talkRoute } from "../../../../../utils/group-talks";
import { linkBase } from "../../../../../utils/sign-in";

import type { ExactMessageId } from "#shared/types";

// The room's people asked into the talk. A room with an outside messenger is posted a link under this console's
// public address.
export default defineEventHandler(async (event): Promise<{ messageId: ExactMessageId; link: { linkId: number; token: string } | null }> => {
  const { chatId, account, headers } = await talkerOf(event);
  const talk = requireTalkNumber(event, "talkId");
  const { messageId, link } = await talkRoute<{ messageId: ExactMessageId | number; link: { linkId: number; token: string } | null }>(`/rooms/${chatId}/group-talks/${talk}/invites`, "POST", {
    body: { account, address: linkBase(event, true) },
    headers
  });

  return { messageId: String(messageId), link };
});
