import { requireOwnSupervisor } from "../../../utils/agent-reach";
import { chooseForSupervisor, choicesChangeOf } from "../../../utils/personal-voices";

import type { SupervisorChoices } from "#shared/personal-voices";

// A persona or a voice chosen for a supervisor, or its own again.
export default defineEventHandler(async (event): Promise<SupervisorChoices> => {
  const name = axisName(getRouterParam(event, "name"));

  await requireOwnSupervisor(event, name);

  return await chooseForSupervisor(event, name, choicesChangeOf(await readBody(event)));
});
