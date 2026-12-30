import { choosableAgents } from "../utils/agent-choices";

import type { MemoryReviewerChoicesView, MemoryReviewerView } from "#shared/axes";

// Who reviews the memories a recall brings up, as the brain holds it, and the agents it may be given to (docs/web.md,
// 「System and organisation」).
export default defineEventHandler(async (event): Promise<MemoryReviewerChoicesView> => {
  await requireAdministrator(event);

  const [seat, agents] = await Promise.all([unitFetch<MemoryReviewerView>(BRAIN, "/reviewer", undefined, BRAIN_CALL), choosableAgents()]);

  return { ...seat, agents };
});
