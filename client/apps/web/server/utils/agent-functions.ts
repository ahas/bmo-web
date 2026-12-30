import type { AgentFunctionView } from "#shared/axes";
import type { components } from "@agency/client/schema";

/** A feature as the console holds it, without the agency's English sentence: the screen says the code's own. */
export function agentFunctionView(one: components["schemas"]["AgentFunction"]): AgentFunctionView {
  return { name: one.name, agent: one.agent ?? null, provider: one.provider ?? null, model: one.model ?? null, code: one.code ?? null };
}
