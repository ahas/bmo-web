import { requireOwnSupervisor } from "../../../utils/agent-reach";
import { supervisorChoices } from "../../../utils/personal-voices";

import type { SupervisorChoices } from "#shared/personal-voices";

// The personas and voices a supervisor may be given, and what is chosen.
export default defineEventHandler(async (event): Promise<SupervisorChoices> => {
  const name = axisName(getRouterParam(event, "name"));

  await requireOwnSupervisor(event, name);

  return await supervisorChoices(event, name);
});
