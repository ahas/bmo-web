import { overrunSettingsOf } from "../utils/overrun-settings";

import type { OverrunSettingsView } from "#shared/overrun-settings";

export default defineEventHandler(async (event): Promise<OverrunSettingsView> => {
  await requireAdministrator(event);

  return overrunSettingsOf(await agencyCall(agency().GET("/settings")));
});
