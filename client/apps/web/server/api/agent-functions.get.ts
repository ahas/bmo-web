import { choosableAgents } from "../utils/agent-choices";
import { agentFunctionView, wantingRoleViews } from "../utils/agent-functions";

import type { AgentFunctionChoicesView } from "#shared/axes";

// Every feature an agent is picked for, as the agency holds it, and the agents each may be given to (docs/web.md,
// 「System and organisation」).
export default defineEventHandler(async (event): Promise<AgentFunctionChoicesView> => {
  await requireAdministrator(event);

  const [listed, agents] = await Promise.all([agencyCall(agency().GET("/agent-functions")), choosableAgents()]);

  return { functions: listed.functions.map(agentFunctionView), wanting: wantingRoleViews(listed.wanting), agents };
});
