import { developerOptionsOf } from "../utils/developer-options";

import type { DeveloperOptionsView } from "#shared/developer-options";

export default defineEventHandler(async (event): Promise<DeveloperOptionsView> => {
  await requireAdministrator(event);

  return developerOptionsOf(await agencyCall(agency().GET("/settings")));
});
