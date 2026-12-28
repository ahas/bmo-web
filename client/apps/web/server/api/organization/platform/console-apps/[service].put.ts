import { wording } from "#shared/wording";

import { switchConsoleApp } from "../../../../utils/apps-off";
import { fail } from "../../../../utils/fail";

// One console app switched off or on for the whole deployment, `{ on }`: the administrator's.
export default defineEventHandler(async (event): Promise<null> => {
  await requireAdministrator(event);
  const { on } = (await readBody<{ on?: unknown }>(event)) ?? {};

  if (typeof on !== "boolean") throw fail(400, wording("organization.error.bad_request"));
  if (!(await switchConsoleApp(getRouterParam(event, "service") ?? "", on))) throw fail(404, wording("apps.error.no_app"));

  return null;
});
