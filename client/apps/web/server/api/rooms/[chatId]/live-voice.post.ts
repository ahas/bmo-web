import { LIVE_VOICE_PHASES } from "#shared/live-talk";
import { wording } from "#shared/wording";

import { talkHeld } from "../../../utils/live-socket";
import { requireReadableRoom } from "../../../utils/room-reach";

import type { LiveVoicePhase } from "#shared/live-talk";

const timed = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value) && value >= 0;

// What this device sounds of a live talk's line, handed to the account's open tabs while it holds the talk
// (docs/web.md, 「Live talk」).
export default defineEventHandler(async (event): Promise<null> => {
  const signed = await signedInUser(event);
  const chatId = requireChatId(event);

  await requireReadableRoom(event, chatId);

  const { briefingId, phase, second, at } = Object(await readBody(event)) as { briefingId?: unknown; phase?: unknown; second?: unknown; at?: unknown };
  // A tab opened before places were told sends neither.
  const placed = second !== undefined || at !== undefined;

  if (!Number.isSafeInteger(briefingId) || !LIVE_VOICE_PHASES.includes(phase as LiveVoicePhase) || (placed && !(timed(second) && timed(at)))) {
    throw fail(400, wording("common.error.bad_action"));
  }

  if (signed.id !== null && talkHeld(chatId, String(signed.id))) {
    publishConsoleEvent("live-voice", { account: signed.id, chatId, briefingId, phase, ...(placed && { second, at }) });
  }

  // Answered 204.
  return null;
});
