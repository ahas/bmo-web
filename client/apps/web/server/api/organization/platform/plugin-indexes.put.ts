import { wording } from "#shared/wording";

import { agencyRoute } from "../../../utils/agency";
import { pocketFirst } from "../../../utils/catalogue-road";

import type { PluginIndexes } from "#shared/plugin-indexes";

// The tool host's refusal names no field, so its code is said as the field's sentence.
const REFUSED = "apps.error.plugin_indexes_refused";

// The public plugin lists written whole, judged by whoever serves them: the administrator's.
export default defineEventHandler(async (event): Promise<PluginIndexes> => {
  const signed = await requireAdministrator(event);

  const { lists, blocked } = (await readBody<{ lists?: unknown; blocked?: unknown }>(event)) ?? {};

  // Anything but the two lists is refused here: a null reads as the return to the defaults.
  if (!Array.isArray(lists) || !Array.isArray(blocked)) throw fail(400, wording("organization.error.bad_request"));

  const asked = { method: "PUT" as const, path: "/catalogue-lists", body: { lists, blocked }, call: { codes: { "bad-request": REFUSED } } };

  return await pocketFirst<PluginIndexes>(signed, asked, async () => {
    const settings = await agencyRoute<{ catalogueIndexes: PluginIndexes }>("PATCH", "/settings", { catalogueIndexes: { lists, blocked } }, {
      fields: { catalogueIndexes: REFUSED }
    });

    return settings.catalogueIndexes;
  });
});
