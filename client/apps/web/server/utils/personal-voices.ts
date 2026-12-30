import { skillName } from "#shared/personal-skills";
import { engineVoiceName } from "#shared/personal-voices";
import { wording } from "#shared/wording";

import { agencyRoute } from "./agency";
import { fail } from "./fail";
import { requireOwnerKey } from "./owner-key";
import { SPEECH_SLOT } from "./slots";
import { unitAt, unitBytes, unitFetch } from "./units";

import type { SignedIn } from "./accounts";
import type { AgencyCall } from "./agency";
import type { PersonalPersonas, PersonalVoice, PersonalVoiceSave, PersonalVoices, SupervisorChoices, SupervisorChoicesChange } from "#shared/personal-voices";
import type { H3Event } from "h3";

// The reader's own voices and personas and a supervisor's choices, read and changed through the agency (docs/web.md,
// 「Settings」). Their own are asked as `service:web` for the account the signed-in login is; a supervisor's choices
// are asked in the reader's name, so the agency judges who may change them.

const CALL: AgencyCall = {
  codes: {
    "not-found": "personal_voices.error.not_found",
    "personal-apps-withheld": "personal_voices.error.make_withheld",
    "bad-request": "personal_voices.error.refused",
    "voice-not-ready": "personal_voices.error.not_ready",
    "no-speech": "personal_voices.error.no_speech",
    "upstream-failed": "personal_voices.error.unreached"
  },
  passStatus: [400, 404, 409, 502]
};

// The voice engine's refusals of a sample.
const SAMPLE_CODES: Readonly<Record<string, string>> = {
  "not-found": "personal_voices.error.not_found",
  "voice-not-ready": "personal_voices.error.not_ready",
  "no-sample-sentence": "personal_voices.error.no_sample",
  "reader-away": "personal_voices.error.reader_away",
  "bad-request": "personal_voices.error.sample_failed",
  "internal-server-error": "personal_voices.error.sample_failed"
};

function accountOf(signed: SignedIn): string {
  if (signed.id === null) throw fail(404, wording("personal_voices.error.no_user"));

  return String(signed.id);
}

/** The voice a route's path names among the reader's own, refused where it is no voice's name. */
export function voiceParam(name: string | undefined): string {
  if (name === undefined || !skillName(name)) throw fail(400, wording("personal_voices.error.not_found"));

  return name;
}

/** A save's body with the fields the agency takes and no other, which it would refuse; an empty optional one is left
 * out. */
export function voiceSaveOf(body: unknown): PersonalVoiceSave {
  const raw = (body ?? {}) as Record<string, unknown>;
  const text = (field: string): string => {
    const value = raw[field];

    if (typeof value !== "string" || value.trim() === "") throw createError({ statusCode: 400, message: wording("personal_voices.error.incomplete"), data: { field, code: null } });

    return value.trim();
  };
  const optional = (field: "adapter" | "licenseUrl") => (typeof raw[field] === "string" && raw[field].trim() !== "" ? { [field]: raw[field].trim() } : {});

  return {
    address: text("address"),
    ...optional("adapter"),
    title: text("title"),
    speaks: text("speaks"),
    referenceWords: text("referenceWords"),
    source: text("source"),
    license: text("license"),
    ...optional("licenseUrl")
  };
}

export async function personalVoices(signed: SignedIn): Promise<PersonalVoices> {
  const held = await agencyRoute<Omit<PersonalVoices, "languages">>("GET", `/personal-voices/${accountOf(signed)}`, undefined, CALL);

  if (held.speech !== "answering") return { ...held, languages: [] };

  const { languages } = await unitFetch<{ languages: string[] }>(SPEECH_SLOT, "/voices?limit=1");

  return { ...held, languages };
}

export async function savePersonalVoice(signed: SignedIn, name: string, save: PersonalVoiceSave): Promise<PersonalVoice> {
  return await agencyRoute<PersonalVoice>("PUT", `/personal-voices/${accountOf(signed)}/${name}`, save, CALL);
}

export async function removePersonalVoice(signed: SignedIn, name: string): Promise<void> {
  await agencyRoute("DELETE", `/personal-voices/${accountOf(signed)}/${name}`, undefined, CALL);
}

export async function personalPersonas(signed: SignedIn): Promise<PersonalPersonas> {
  return await agencyRoute<PersonalPersonas>("GET", `/personal-personas/${accountOf(signed)}`, undefined, CALL);
}

/** A change of what is chosen, a kind left out staying left out, which differs from the null that returns it. */
export function choicesChangeOf(body: unknown): SupervisorChoicesChange {
  const raw = (body ?? {}) as Record<string, unknown>;
  const change: SupervisorChoicesChange = {};

  for (const kind of ["persona", "voice"] as const) {
    if (!Object.hasOwn(raw, kind)) continue;

    const item = raw[kind];

    if (item !== null && typeof item !== "string") throw fail(400, wording("common.error.bad_action"));

    change[kind] = item;
  }

  return change;
}

export async function supervisorChoices(event: H3Event, name: string): Promise<SupervisorChoices> {
  return await agencyRoute<SupervisorChoices>("GET", `/supervisors/${encodeURIComponent(name)}/choices`, undefined, CALL, event);
}

export async function chooseForSupervisor(event: H3Event, name: string, change: SupervisorChoicesChange): Promise<SupervisorChoices> {
  return await agencyRoute<SupervisorChoices>("PUT", `/supervisors/${encodeURIComponent(name)}/choices`, change, CALL, event);
}

/** A sample of a voice, asked of the voice engine for the signed-in reader, who hears their own and their copies. */
export async function voiceSample(signed: SignedIn, voiceName: string | undefined): Promise<Response> {
  if (voiceName === undefined || !engineVoiceName(voiceName)) throw fail(404, wording("personal_voices.error.not_found"));
  if (unitAt(SPEECH_SLOT) === null) throw fail(503, wording("personal_voices.error.no_speech"));

  return await unitBytes(SPEECH_SLOT, `/voices/${voiceName}/sample`, { headers: { "owner-key": requireOwnerKey(signed) }, codes: SAMPLE_CODES });
}
