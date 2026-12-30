import { wording } from "#shared/wording";

import { requireOwnSupervisor } from "../../../utils/agent-reach";
import { wearPersonaPicture } from "../../../utils/persona-picture";

// A persona's picture set as the supervisor's profile photo, asked for by its own press and by nothing else.
export default defineEventHandler(async (event): Promise<null> => {
  const name = axisName(getRouterParam(event, "name"));

  await requireOwnSupervisor(event, name);

  const item = ((await readBody<{ item?: unknown }>(event)) ?? {}).item;

  if (typeof item !== "string" || item === "") throw fail(400, wording("app_catalogue.error.picture_unread"));

  await wearPersonaPicture(await signedInUser(event), name, item);

  return null;
});
