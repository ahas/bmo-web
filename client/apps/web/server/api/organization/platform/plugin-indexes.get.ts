import { agencyRoute } from "../../../utils/agency";
import { pocketFirst } from "../../../utils/catalogue-road";

import type { PluginIndexes } from "#shared/plugin-indexes";

// The public plugin lists the deployment reads (docs/web.md, 「System and organisation」, the apps tab with the platform
// chosen): the administrator's.
export default defineEventHandler(async (event): Promise<PluginIndexes> => {
  const signed = await requireAdministrator(event);

  return await pocketFirst<PluginIndexes>(signed, { method: "GET", path: "/catalogue-lists" }, async () =>
    (await agencyRoute<{ catalogueIndexes: PluginIndexes }>("GET", "/settings")).catalogueIndexes
  );
});
