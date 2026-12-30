import { wording, spokenLanguage } from "#shared/wording";

import { listUsers } from "./account-service";
import { installGithub } from "./app-catalogue";
import { standSupervisor } from "./account-standing";
import { agency, agencyCall } from "./agency";
import { guideMadeSupervisor, guideViewOf, keptGuide } from "./guides";
import { ownerHeaders, requireOwnerKey } from "./owner-key";
import { defaultAnswerer, defaultSupervisorMissing } from "./owner";
import { receiver, receiverCall, SUPERVISOR_CODES } from "./receiver";

import type { H3Event } from "h3";
import type { CatalogueApp } from "#shared/app-catalogue";
import type { SignedIn } from "./accounts";
import type { GuideDraft, GuideView } from "#shared/guide";
import type { components } from "@bmo/receiver-client/schema";

// The first supervisor of an install, made and greeted from the start guide's choices (docs/web.md, 「The start
// guide」). It is registered under the default answerer's name; the name a person gave is its label and its room's title.

// The agency's refusals of a greeting, each with the pack's sentence for it.
const GREETING_CODES: Readonly<Record<string, string>> = {
  "not-found": "guide.error.persona_gone",
  "no-login-open": "guide.error.greeting_closed",
  "no-answer": "guide.error.greeting_unanswered"
};

/** The choices kept, whole and on a provider that can answer; refused where they are not. */
function chosen(view: GuideView): GuideDraft {
  const draft = view.draft;

  if (draft === null || draft.name.trim() === "" || draft.provider === "" || draft.model === "") throw fail(400, wording("guide.error.draft_incomplete"));
  if (!view.answering.includes(draft.provider)) throw fail(409, wording("agents.error.supervisor_provider", { provider: draft.provider }));

  return draft;
}

// Only the chosen kind's is sent: the agency takes an item over a text.
function personaOf(draft: GuideDraft): { persona?: string; personaItem?: string } {
  if (draft.persona === "marketplace") return { personaItem: draft.personaItem };

  const text = draft.personaText.trim();

  return draft.persona === "own" && text !== "" ? { persona: text } : {};
}

/** A repository installed from the guide, reviewed on the model chosen while no supervisor stands to review it. */
export async function installAsChosen(
  event: H3Event,
  signed: SignedIn,
  url: string,
  pick: { commit: string | null; language: string | null },
  company: unknown
): Promise<CatalogueApp> {
  const { provider, model } = chosen(await guideViewOf(event, signed));

  return await installGithub(signed, url, { ...pick, reviewRoad: { provider, model } }, company);
}

/** One greeting said as the supervisor about to be made would say it, in the reader's language. */
export async function greetAsChosen(event: H3Event, signed: SignedIn): Promise<{ text: string }> {
  const draft = chosen(await guideViewOf(event, signed));
  const said = await agencyCall(
    agency(event).POST("/greeting-runs", {
      body: { label: draft.name.trim(), provider: draft.provider, model: draft.model, language: spokenLanguage(), ...personaOf(draft) }
    }),
    { codes: GREETING_CODES }
  );

  return { text: said.text };
}

// Members who joined while no supervisor stood are given theirs, behind the answer, one after another.
function standMembers(key: string): void {
  void (async () => {
    for (const one of await listUsers({ key })) {
      const user = Number(one.user);

      if (!Number.isSafeInteger(user)) continue;
      await standSupervisor(user).catch((error: unknown) => console.error(`account ${user}: its BMO could not be made: ${String(error)}`));
    }
  })().catch((error: unknown) => console.error(`the members without a BMO could not be listed: ${String(error)}`));
}

/**
 * The first supervisor registered from the choices kept, filed under the administrator making it. One that stands
 * already is left as it is and answered the same, so asking twice makes one; where no choices are left either, the
 * making is behind the reader and nothing is touched.
 */
export async function makeFirstSupervisor(event: H3Event, signed: SignedIn): Promise<void> {
  const key = requireOwnerKey(signed);
  const missing = await defaultSupervisorMissing();

  if (missing === null) throw fail(503, wording("guide.error.read_failed"));
  if (!missing && (await keptGuide(Number(key)))?.draft == null) return;

  if (missing) {
    const draft = chosen(await guideViewOf(event, signed));
    const name = await defaultAnswerer();

    if (name === null) throw fail(503, wording("room.error.receiver_unreachable"));

    const body = {
      name,
      label: draft.name.trim(),
      room: draft.name.trim(),
      provider: draft.provider,
      model: draft.model,
      ...personaOf(draft),
      repository: null,
      ownerAccount: signed.id,
      sessionScope: "agent"
    } as components["schemas"]["SupervisorRequest"];

    try {
      await receiverCall(receiver().POST("/supervisors", { body, headers: ownerHeaders(signed) }), { codes: SUPERVISOR_CODES });
    } catch (error) {
      // Another ask made it between the read and this one.
      if ((error as { data?: { code?: unknown } }).data?.code !== "name-taken") throw error;
    }
  }

  await guideMadeSupervisor(Number(key));

  standMembers(key);
}
