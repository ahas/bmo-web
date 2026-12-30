// The voices and personas a person keeps of their own, and what a supervisor's may be chosen from (docs/web.md,
// 「Settings」; the agency's `docs/api.md`, 「personal-voices」 and `docs/supervisors.md`, 「A chosen persona and voice」).

/** Whether the voice engine answered: it may be attached to nothing, or not answer. */
export type SpeechAnswer = "answering" | "unfilled" | "unanswered";

export type VoiceState = "fetching" | "ready" | "failed";

/** One string, or one per language. */
export type VoiceTitle = string | Record<string, string>;

/** One voice the reader added from a GitHub repository. */
export interface PersonalVoice {
  name: string;
  // Its name at the voice engine, which its sample is asked by.
  voiceName: string;
  title: VoiceTitle;
  speaks: string;
  source: string;
  license: string;
  licenseUrl: string | null;
  repository: string;
  commit: string;
  referenceWords: string;
  state: VoiceState;
  failure: string | null;
}

export interface PersonalVoices {
  speech: SpeechAnswer;
  voices: PersonalVoice[];
  // The codes of the languages the voice engine reads; none where it did not answer.
  languages: string[];
}

/** A voice added or changed, by the addresses of its files. */
export interface PersonalVoiceSave {
  address: string;
  adapter?: string;
  title: string;
  speaks: string;
  referenceWords: string;
  source: string;
  license: string;
  licenseUrl?: string;
}

/** The persona one of the reader's supervisors wears of its own. */
export interface PersonalPersona {
  supervisor: string;
  label: string | null;
  text: string;
}

export interface PersonalPersonas {
  personas: PersonalPersona[];
}

export interface PersonaChoice {
  item: string;
  title: VoiceTitle;
  // Whether its plugin has a picture to read.
  picture?: boolean;
}

export interface VoiceChoice {
  item: string;
  voiceName: string;
  title: VoiceTitle;
  // Null where the voice engine was not read.
  state: VoiceState | null;
  failure: string | null;
}

/** What a supervisor may wear and speak in: its own, what its owner installed and, for a voice, what they added. */
export interface SupervisorChoices {
  speech: SpeechAnswer;
  persona: { original: string | null; chosen: string | null; installed: PersonaChoice[] };
  voice: { original: string | null; chosen: string | null; installed: VoiceChoice[]; own: VoiceChoice[] };
}

/** What is chosen: a kind left out stays, and null returns it to the supervisor's own. */
export interface SupervisorChoicesChange {
  persona?: string | null;
  voice?: string | null;
}

/** A voice's name at the voice engine: an installed one's or the reader's own. */
export function engineVoiceName(name: string): boolean {
  return /^[io]-[0-9a-f]{16}$/.test(name);
}
