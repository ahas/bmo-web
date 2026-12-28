import { briefingStateOf } from "#shared/voice-briefings";

import { appBriefing, readableBriefing } from "../../../utils/briefing-reads";

import type { AppBriefing, VoiceBriefing } from "#shared/types";

// One briefing of a room the reader reads, such as for the message it speaks once that is named.
export default defineEventHandler(async (event): Promise<AppBriefing & { state: VoiceBriefing["state"] }> => {
  await requireUserSession(event);

  const briefing = await readableBriefing(event, requireBriefingId(event));

  return { ...appBriefing(briefing), state: briefingStateOf(briefing.state) };
});
