import { wording } from "#shared/wording";

import { accountBriefingReading, briefingReadingOf } from "../../utils/voice-briefing-reading";

import type { BriefingChoice } from "#shared/room-shapes";

// The signed-in account's choice, kept as it is pressed. The account is the session's, never one the request names.
export default defineEventHandler(async (event): Promise<BriefingChoice> => {
  const account = voiceAccountOf(await signedInUser(event));
  const body = await readBody<{ reading?: unknown }>(event);
  const reading = briefingReadingOf(body?.reading);

  if (reading === undefined) throw fail(400, wording("briefing.error.bad_reading"));

  return { reading: await accountBriefingReading(account, reading) };
});
