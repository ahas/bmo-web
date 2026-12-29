import type { PluginIndexes } from "#shared/plugin-indexes";

// The public plugin lists the deployment reads (docs/web.md, 「System and organisation」, the apps tab with the platform
// chosen): the administrator's.
export default defineEventHandler(async (event): Promise<PluginIndexes> => {
  await requireAdministrator(event);

  return (await agencyRoute<{ catalogueIndexes: PluginIndexes }>("GET", "/settings")).catalogueIndexes;
});
