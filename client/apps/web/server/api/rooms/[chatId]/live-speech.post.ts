import { TAKEN_BACK_KIND } from "#shared/config";
import { exactMessageIdOf } from "#shared/message-ids";
import { withoutMark } from "#shared/text-marks";
import { wording } from "#shared/wording";

import { markedOf } from "../../../utils/archive";
import { untilLetGo } from "../../../utils/live-request";
import { liveAgent, ownRoomSupervisor, spokenMessage, talkLines } from "../../../utils/live-talk";
import { exactMessage, receiverRoute } from "../../../utils/receiver";
import { requireWritableRoom } from "../../../utils/room-reach";

// A person who pressed the button is waiting; the receiver gives up on a word read two ways at 45 s.
const WORDS_WAIT_MS = 50_000;

// The receiver's code for a line holding a word whose reading it has not settled, and the reason the failed line carries.
const UNDECIDED = "undecided";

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

  if (said === UNDECIDED) return talkLines(aborted, async (write) => write({ type: "failed", code: "voice", handed: false, answerId: null, reason: UNDECIDED }));

  // A voice note keeps what it said in its transcript.
  return spokenMessage(agent, said?.text ?? (message.transcript?.trim() || withoutMark(markedOf(message)).words), aborted, said?.language ?? null);
});

// The words the receiver says the line in; none where it refuses or fails, and the message's own are read. A line it has
// not settled, or does not answer in time, is not read at all: its own words may sound wrong.
async function wordsOf(chatId: number, messageId: string, account: number, letGo: AbortSignal): Promise<{ text: string; language: string | null } | typeof UNDECIDED | null> {
  const late = AbortSignal.timeout(WORDS_WAIT_MS);

  try {
    const said = await receiverRoute<{ text?: unknown; language?: unknown }>(`/rooms/${chatId}/messages/${messageId}/spoken-words`, {
      method: "POST",
      body: { account },
      signal: AbortSignal.any([letGo, late])
    });

    if (typeof said?.text !== "string" || said.text.trim() === "") throw new Error("the receiver answered no words");

    return { text: said.text, language: typeof said.language === "string" ? said.language : null };
  } catch (error) {
    const unread = late.aborted || (error as { data?: { code?: unknown } }).data?.code === UNDECIDED;

    if (!letGo.aborted) console.warn(`room ${chatId}: message ${messageId} is ${unread ? "not read" : "read as written"}: ${String(error)}`);

    return unread ? UNDECIDED : null;
  }
}
