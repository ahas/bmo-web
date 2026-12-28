import { readableBriefing } from "../../../utils/briefing-reads";
import { briefingSound } from "../../../utils/voice";

// A briefing's sound, OGG/Opus, the range a player seeking through it asked for handed on, for who reads its room.
export default defineEventHandler(async (event) => {
  await requireUserSession(event);

  const { id } = await readableBriefing(event, requireBriefingId(event));

  return sendWebResponse(event, await briefingSound(id, getRequestHeader(event, "range")));
});
