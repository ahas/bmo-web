import { consoleApps } from "../../../utils/apps-off";

import type { ConsoleApps } from "#shared/console-apps";

// Every app that can be switched off for the whole deployment, with what goes with it: the administrator's.
export default defineEventHandler(async (event): Promise<ConsoleApps> => {
  await requireAdministrator(event);

  return { apps: consoleApps() };
});
