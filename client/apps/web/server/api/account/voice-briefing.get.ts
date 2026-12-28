import { accountBriefingReading } from "../../utils/voice-briefing-reading";

import type { BriefingChoice } from "#shared/room-shapes";

// How the voice briefing reads a message to the signed-in account.
export default defineEventHandler(async (event): Promise<BriefingChoice> => {
  const account = voiceAccountOf(await signedInUser(event));

  return { reading: await accountBriefingReading(account) };
});
