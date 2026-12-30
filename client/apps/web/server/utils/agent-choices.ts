import type { ChoosableAgentView } from "#shared/axes";

import { agency, agencyCall } from "./agency";

/** The agents a feature may be given to: every one of the agency's but its declarations, which take no run. */
export async function choosableAgents(): Promise<ChoosableAgentView[]> {
  const listed = await agencyCall(agency().GET("/role-agents"));

  return listed.items
    .filter((one) => !one.declared)
    .map((one) => ({ name: one.name, label: one.label ?? null, provider: one.provider ?? null, model: one.model ?? null }));
}
