import { briefingSwitches } from "../utils/briefing-switches";

import type { BriefingSwitches } from "#shared/types";

// The voice briefing's switches as the receiver keeps them (its `docs/api.md`, `GET /voice-briefing`), which every
// signed-in account reads and the administrator alone sets.
export default defineEventHandler(async (event): Promise<BriefingSwitches> => {
  await requireUserSession(event);

  return briefingSwitches(await unitFetch<Record<string, unknown>>("RECEIVER", "/voice-briefing", undefined, { codes: RECEIVER_CODES }));
});
