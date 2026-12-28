import { TAKEN_BACK_KIND } from "#shared/config";
import { exactMessageIdOf } from "#shared/message-ids";
import { withoutMark } from "#shared/text-marks";
import { wording } from "#shared/wording";

import { markedOf } from "../../../utils/archive";
import { untilLetGo } from "../../../utils/live-request";
import { liveAgent, ownRoomSupervisor, spokenMessage } from "../../../utils/live-talk";
import { exactMessage, receiverRoute } from "../../../utils/receiver";
import { requireWritableRoom } from "../../../utils/room-reach";

// Longer than the receiver takes to word a line (its `aloud_within_ms`, 30 s).
const WORDS_WAIT_MS = 40_000;

// The answer the supervisor's own round gave to a handed turn, said in the talk's voice (docs/web.md, 「Live talk」): one
// message of the room, and only one of the agent the talk is held with, never a line it took back.
export default defineEventHandler(async (event): Promise<Response> => {
  await requireUserSession(event);

  const chatId = requireChatId(event);

  await requireWritableRoom(event, chatId);
  const agent = await liveAgent(chatId, await signedInUser(event), await ownRoomSupervisor(chatId));

  if (agent === null) throw fail(409, wording("room.error.live_unavailable"));

  const body = await readBody<{ messageId?: unknown }>(event);
  const messageId = typeof body?.messageId === "string" ? exactMessageIdOf(body.messageId) : null;

  if (messageId === null) throw fail(400, wording("common.error.bad_action"));

  const message = await exactMessage(chatId, messageId);

  if (message.agentName !== agent.name || message.kind === TAKEN_BACK_KIND) throw fail(404, wording("room.error.message_unknown"));

  const aborted = untilLetGo(event);
  const said = await wordsOf(chatId, messageId, agent.account, aborted.signal);

  // A voice note keeps what it said in its transcript.
  return spokenMessage(agent, said?.text ?? (message.transcript?.trim() || withoutMark(markedOf(message)).words), aborted, said?.language ?? null);
});

// The words the receiver says the line in; none where it refuses, fails or answers none in time, and the message's own are read.
async function wordsOf(chatId: number, messageId: string, account: number, letGo: AbortSignal): Promise<{ text: string; language: string | null } | null> {
  try {
    const said = await receiverRoute<{ text?: unknown; language?: unknown }>(`/rooms/${chatId}/messages/${messageId}/spoken-words`, {
      method: "POST",
      body: { account },
      signal: AbortSignal.any([letGo, AbortSignal.timeout(WORDS_WAIT_MS)])
    });

    if (typeof said?.text !== "string" || said.text.trim() === "") throw new Error("the receiver answered no words");

    return { text: said.text, language: typeof said.language === "string" ? said.language : null };
  } catch (error) {
    if (!letGo.aborted) console.warn(`room ${chatId}: message ${messageId} is read as written: ${String(error)}`);

    return null;
  }
}
