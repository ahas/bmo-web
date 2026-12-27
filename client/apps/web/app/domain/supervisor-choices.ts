import type { SupervisorChoices, SupervisorChoicesChange, VoiceChoice } from "#shared/personal-voices";

// A supervisor's chosen persona and voice as the settings form holds them: the empty string is its own.

export interface ChoiceDraft {
  persona: string;
  voice: string;
}

export function choiceDraft(view: SupervisorChoices): ChoiceDraft {
  return { persona: view.persona.chosen ?? "", voice: view.voice.chosen ?? "" };
}

/** The kinds that moved alone, since a voice sent unchanged could refuse a persona's change where nothing speaks. */
export function choiceChange(now: ChoiceDraft, held: ChoiceDraft): SupervisorChoicesChange {
  return {
    ...(now.persona === held.persona ? {} : { persona: now.persona === "" ? null : now.persona }),
    ...(now.voice === held.voice ? {} : { voice: now.voice === "" ? null : now.voice })
  };
}

export function voiceChoices(view: SupervisorChoices | null): VoiceChoice[] {
  return view === null ? [] : [...view.voice.installed, ...view.voice.own];
}
