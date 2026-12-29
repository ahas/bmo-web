import { wording } from "#shared/wording";

import type { MemoryReviewerView } from "#shared/axes";

// The review's agent chosen or turned off (the brain's `docs/boundary-api.md`, 「The reviewer」): null stands for its
// default agent. The answer is the seat as the brain then holds it.
export default defineEventHandler(async (event): Promise<MemoryReviewerView> => {
  await requireAdministrator(event);

  const body = await readBody<{ on?: unknown; agent?: unknown }>(event);
  const on = body?.on;
  const agent = body?.agent;

  if (typeof on !== "boolean" || (agent !== null && (typeof agent !== "string" || agent === ""))) throw fail(400, wording("common.error.bad_action"));

  return await unitFetch<MemoryReviewerView>(BRAIN, "/reviewer", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ on, agent }) }, BRAIN_CALL);
});
