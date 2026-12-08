import { registerChatAgent } from "../../apps/web/shared/agent-names";

// The chat agent's names as a deployment's settings give them, registered before every test file as the app's and its
// server's plugins register them as they start. A test that registers other names puts these back as it ends.
export const DEPLOYED_CHAT_AGENT = { name: "agent-a", label: "Agent A" };

export function registerDeployedChatAgent(): void {
  registerChatAgent(DEPLOYED_CHAT_AGENT);
}

registerDeployedChatAgent();
