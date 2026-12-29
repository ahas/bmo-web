import { wording } from "#shared/wording";

import { liveAgent, ownRoomSupervisor } from "../../../../../utils/live-talk";
import { holdAsPerson } from "../../../../../utils/live-socket";
import { messageToActOn } from "../../../../../utils/message-acts";
import { MESSAGE_IDS, receiverRoute, voiceAccountOf } from "../../../../../utils/receiver";

import type { ExactMessageId, MessageAct } from "#shared/types";

interface Restored {
  messageId: ExactMessageId;
  // The talk the sound was heard in, and the number the voice engine gave its voice there.
  talk: string;
  voice: number | null;
}

// A device's speech restored as the reader's own words (the receiver's `docs/api.md`, 「Sounds」), heard by the speech
// service the talk is heard by; a talk still open then holds that voice to be a person's.
export default defineEventHandler(async (event): Promise<MessageAct> => {
  const { chatId, messageId, headers } = await messageToActOn(event);
  const signed = await signedInUser(event);
  const speaker = voiceAccountOf(signed);
  const agent = await liveAgent(chatId, signed, await ownRoomSupervisor(chatId));

  if (agent === null) throw fail(409, wording("room.error.live_unavailable"));

  const restored = await receiverRoute<Restored>(
    `/rooms/${chatId}/live-sounds/${messageId}/spoken`,
    { method: "PUT", headers, body: { account: speaker, ...(agent.hearing === null ? {} : { service: agent.hearing }) } },
    { passStatus: [403, 422], exactIds: MESSAGE_IDS }
  );

  if (restored.voice !== null) holdAsPerson(chatId, restored.talk, restored.voice);

  return { messageId: restored.messageId };
});
