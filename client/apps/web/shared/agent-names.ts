// The chat agent's names, which stand in no code file and no language pack (docs/language-pack.md): the name its
// messages stand under, and the label rooms call it by. The deployment's settings name them, and the app and its
// server each register them once as they start (`plugins/names`), before anything is drawn or answered.

import type { Translate } from "./wording";

export interface ChatAgentNames {
  // The name the chat agent's messages stand under, as its registration gives it.
  name: string;
  // What a room calls it, the label its registration carries.
  label: string;
}

let names: ChatAgentNames | null = null;

/** The names the settings give, registered for every reader of `chatAgent`. Each is required, so a name left empty is
 * thrown, naming the setting that gives it, and the app and its server do not start without both. */
export function registerChatAgent(given: ChatAgentNames): void {
  if (given.name === "") throw new Error("NUXT_PUBLIC_CHAT_AGENT_NAME is not set: the chat agent's name is required");
  if (given.label === "") throw new Error("NUXT_PUBLIC_CHAT_AGENT_LABEL is not set: the chat agent's label is required");
  names = { name: given.name, label: given.label };
}

/** The chat agent's names, as the settings give them; read before they are registered, it is thrown. */
export function chatAgent(): ChatAgentNames {
  if (names === null) throw new Error("the chat agent's names are read before plugins/names registered them");

  return names;
}

/** What the console is called, on a tab, at the head of its screens and under an installed copy's icon: the pack's
 * name for it, filled with the chat agent's label. */
export function consoleName(t: Translate, key: "app.label.name" | "app.label.manifest_name" = "app.label.name"): string {
  return t(key, { agent: chatAgent().label });
}
