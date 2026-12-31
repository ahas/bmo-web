import type { WorkspaceOverlaps } from "#shared/workspace";

// What live items' branches clash on, with main and with each other, for the TODO board's conflict mark (docs/web.md, 「An item's workspace」).
export default defineEventHandler(async (event): Promise<WorkspaceOverlaps> => {
  await requireUserSession(event);

  return await agencyRoute<WorkspaceOverlaps>("GET", "/workspace-overlaps", undefined, {}, event);
});
