import { appUrl } from "./urls";

import type { BriefingSwitches } from "#shared/types";
import type { Ref } from "vue";

// What the console shares with the briefing player a service brings (docs/web.md, 「Messages」, the briefing's
// player): whether a live talk is on, what the player shows and what waits behind it, and the asks to play the trial
// voice and to drop it while it waits.

/** The briefing the player stands, as far as the console reads it; `waiting` is one that plays by itself once another
 * tab's voice ends. */
export interface BriefingShown {
  key: string;
  phase: "loading" | "playing" | "waiting" | "paused" | "blocked";
  stop: () => void;
}

export const BRIEFING_TRIAL_KEY = "trial";

/** Whether a phone app plays the briefings, so the player a service brings stands down (docs/phone-app.md). */
export function briefingHostState(): Ref<boolean> {
  return useState("bmo-briefing-host", () => false);
}

/** The switches as the settings last set them, null until they set any. */
export function briefingSwitchesState(): Ref<BriefingSwitches | null> {
  return useState<BriefingSwitches | null>("bmo-briefing-switches", () => null);
}

/** Whether this page, or one it frames, holds a live talk, opening included; no briefing sounds by itself over it. */
export function liveTalkingState(): Ref<boolean> {
  return useState("bmo-live-talking", () => false);
}

export function briefingState(): Ref<BriefingShown | null> {
  return useState<BriefingShown | null>("bmo-briefing", () => null);
}

/** The keys of what waits behind the briefing standing in the player, in the order it will play, as the player keeps
 * them. */
export function briefingQueueState(): Ref<string[]> {
  return useState<string[]>("bmo-briefing-queue", () => []);
}

// The trial voice: about a minute of the chat agent's voice, shipped with the console as a file.
const TRIAL_FILE = "/briefing-trial.ogg";

/** Asks the player a service brings to play the trial voice, under the state it watches; a press on it while it plays
 * leads to `to`. */
export function useTrialBriefing(): (to: string) => void {
  const asked = useState<{ src: string; to: string } | null>("bmo-briefing-trial", () => null);

  return (to) => {
    asked.value = { src: appUrl(TRIAL_FILE), to };
  };
}

/** Asks the player to take the trial voice out from among those waiting, and nothing else, under the state it watches
 * and sets back once it has. */
export function useTrialBriefingDrop(): () => void {
  const asked = useState("bmo-briefing-trial-drop", () => false);

  return () => {
    asked.value = true;
  };
}
