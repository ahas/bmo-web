import { voiceEvent } from "../../../../app/domain/unit-events";
import { requireReadableRoom } from "../../../utils/room-reach";
import { SPEECH_SLOT } from "../../../utils/slots";
import { unitFetch } from "../../../utils/units";
import { BRIEFING_MESSAGE_IDS } from "../../../utils/voice";

import type { BotEvent } from "#shared/types";

// The room's latest spoken lines, the oldest first, each as the voice engine's event of where it stands, for a
// talk that was broken and heard none of them (docs/web.md, 「Live talk」).

const LINES = 20;

// The event that would have told of a briefing as it now stands.
function kindOf({ state, soundAt }: Record<string, unknown>): string {
  if (state === "done" || state === "failed" || state === "stopped") return "briefing.ended";

  return typeof soundAt === "number" ? "briefing.sounding" : "briefing.created";
}

export default defineEventHandler(async (event): Promise<BotEvent[]> => {
  const chatId = requireChatId(event);

  await requireReadableRoom(event, chatId);

  const page = await unitFetch<{ items: Record<string, unknown>[] }>(SPEECH_SLOT, `/briefings?chatId=${chatId}&kind=speech&limit=${LINES}`, undefined, { exactIds: BRIEFING_MESSAGE_IDS });

  return page.items.toReversed().flatMap((row) => voiceEvent({ kind: kindOf(row), data: row }) ?? []);
});
