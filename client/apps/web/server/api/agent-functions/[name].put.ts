import { agentFunctionView } from "../../utils/agent-functions";
import { wording } from "#shared/wording";

import type { AgentFunctionView } from "#shared/axes";

// A feature's agent picked (the agency's `docs/api.md`, 「agent-functions」): an agent's name, `off`, or null for the
// default. The answer is the feature as the agency then holds it.
export default defineEventHandler(async (event): Promise<AgentFunctionView> => {
  await requireAdministrator(event);

  const name = getRouterParam(event, "name", { decode: true }) ?? "";
  const body = await readBody<{ agent?: unknown }>(event);
  const agent = body?.agent;

  if (name === "" || (agent !== null && (typeof agent !== "string" || agent === ""))) throw fail(400, wording("common.error.bad_action"));

  const saved = await agencyCall(agency().PUT("/agent-functions/{name}", { params: { path: { name } }, body: { agent } }), {
    codes: { "unknown-agent": "agents.error.function_unknown_agent" }
  });

  return agentFunctionView(saved);
});
