import type { AgentFunctionView, UnusedModelView, WantingRoleView } from "#shared/axes";
import type { components } from "@agency/client/schema";

function unusedModelViews(models: UnusedModelView[] | undefined): UnusedModelView[] {
  return (models ?? []).map(({ provider, model, code }) => ({ provider, model, code }));
}

/** A feature as the console holds it, without the agency's English sentences: the screen says the codes' own. */
export function agentFunctionView(one: components["schemas"]["AgentFunction"]): AgentFunctionView {
  return {
    name: one.name,
    role: one.role,
    agent: one.agent ?? null,
    provider: one.provider ?? null,
    model: one.model ?? null,
    code: one.code ?? null,
    passed: unusedModelViews(one.passed)
  };
}

export function wantingRoleViews(wanting: components["schemas"]["AgentFunctionList"]["wanting"]): WantingRoleView[] {
  return (wanting ?? []).map((one) => ({ role: one.role, label: one.label, models: unusedModelViews(one.models) }));
}
