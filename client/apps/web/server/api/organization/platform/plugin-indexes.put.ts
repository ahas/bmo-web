import { wording } from "#shared/wording";

import type { PluginIndexes } from "#shared/plugin-indexes";

// The public plugin lists written whole, which the agency judges: the administrator's.
export default defineEventHandler(async (event): Promise<PluginIndexes> => {
  await requireAdministrator(event);

  const { lists, blocked } = (await readBody<{ lists?: unknown; blocked?: unknown }>(event)) ?? {};

  // Anything but the two lists is refused here: the agency reads a null as the return to its defaults.
  if (!Array.isArray(lists) || !Array.isArray(blocked)) throw fail(400, wording("organization.error.bad_request"));

  const settings = await agencyRoute<{ catalogueIndexes: PluginIndexes }>("PATCH", "/settings", { catalogueIndexes: { lists, blocked } }, {
    fields: { catalogueIndexes: "apps.error.plugin_indexes_refused" }
  });

  return settings.catalogueIndexes;
});
