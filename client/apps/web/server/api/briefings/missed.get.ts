import { MISSED_REACH_MS, missedBriefings } from "../../utils/briefing-reads";
import { requireSince } from "../../utils/request";

import type { AppBriefing } from "#shared/types";

// What an app woken by a voice notice has not heard (docs/web.md, 「Access」): the auto-played briefings finished
// after `since`, at most a day back.
export default defineEventHandler(async (event): Promise<{ items: AppBriefing[] }> => {
  await requireUserSession(event);

  const floor = Date.now() - MISSED_REACH_MS;
  const asked = getQuery(event).since;
  const since = asked === undefined ? floor : Math.max(requireSince(asked), floor);
  const { id } = await signedInUser(event);

  return { items: await missedBriefings(event, since, id) };
});
