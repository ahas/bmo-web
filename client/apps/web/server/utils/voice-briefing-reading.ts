import { wording } from "#shared/wording";
import { BRIEFING_READINGS } from "#shared/room-shapes";

import type { BriefingReading } from "#shared/room-shapes";

export function briefingReadingOf(value: unknown): BriefingReading | undefined {
  return BRIEFING_READINGS.find((reading) => reading === value);
}

/** One account's choice read from, or written to, the receiver (its `docs/api.md`,
 * `GET`/`PUT /accounts/{account}/voice-briefing`). */
export async function accountBriefingReading(account: number, write?: BriefingReading): Promise<BriefingReading> {
  const init = write === undefined
    ? undefined
    : { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ reading: write }) };
  const answer = await unitFetch<{ reading?: unknown }>("RECEIVER", `/accounts/${account}/voice-briefing`, init, { codes: RECEIVER_CODES });
  const reading = briefingReadingOf(answer?.reading);

  if (reading === undefined) throw fail(502, wording(write === undefined ? "briefing.error.settings_read_failed" : "briefing.error.settings_write_failed"));

  return reading;
}
