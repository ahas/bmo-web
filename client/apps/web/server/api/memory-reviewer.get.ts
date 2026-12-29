import type { MemoryReviewerChoicesView, MemoryReviewerView } from "#shared/axes";

// Who reviews the memories a recall brings up, as the brain holds it, and the agents it may be given to: every one of
// the agency's but its declarations, which take no run (docs/web.md, 「System and organisation」).
export default defineEventHandler(async (event): Promise<MemoryReviewerChoicesView> => {
  await requireAdministrator(event);

  const [seat, listed] = await Promise.all([
    unitFetch<MemoryReviewerView>(BRAIN, "/reviewer", undefined, BRAIN_CALL),
    agencyCall(agency().GET("/role-agents"))
  ]);

  return {
    ...seat,
    agents: listed.items
      .filter((one) => !one.declared)
      .map((one) => ({ name: one.name, label: one.label ?? null, provider: one.provider ?? null, model: one.model ?? null }))
  };
});
