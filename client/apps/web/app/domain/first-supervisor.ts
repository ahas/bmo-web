import { EMPTY_DRAFT } from "#shared/guide";

import type { GuideDraft } from "#shared/guide";

/** Whether the choices kept name a supervisor that can be made now. */
export function draftComplete(draft: GuideDraft | null, answering: readonly string[]): boolean {
  return draft !== null && draft.name.trim() !== "" && answering.includes(draft.provider) && draft.model !== "";
}

/** Whether the kind of persona chosen holds what it speaks in. */
export function personaChosen(draft: GuideDraft): boolean {
  if (draft.persona === "own") return draft.personaText.trim() !== "";

  return draft.persona === "none" || draft.personaItem !== "";
}

/** The choices filled in, and why their provider's models could not be read, where they could not. */
export interface FilledDraft {
  draft: GuideDraft;
  unread: { why: unknown } | null;
}

/**
 * The choices with what they miss filled in, so the first supervisor can be greeted and made at any of its steps: the
 * name given, a provider that answers, the road just connected ahead of the first, and a model it holds. A choice that
 * still stands is kept. Models that cannot be read leave the model unfilled and every other choice in place.
 */
export async function filledDraft(
  draft: GuideDraft | null,
  defaults: { name: string; answering: readonly string[]; road: string | null },
  modelsOf: (provider: string) => Promise<readonly string[]>
): Promise<FilledDraft> {
  const held = draft ?? EMPTY_DRAFT;
  const [road = "", registered] = (defaults.road ?? "").split("::");
  const standing = defaults.answering.includes(held.provider) ? held.provider : null;
  const provider = standing ?? (defaults.answering.includes(road) ? road : (defaults.answering[0] ?? ""));
  let model = standing === null ? "" : held.model;
  let unread: FilledDraft["unread"] = null;

  if (model === "" && provider !== "") {
    try {
      const models = await modelsOf(provider);

      model = models.find((one) => provider === road && (one === registered || one === defaults.road)) ?? models[0] ?? "";
    } catch (why) {
      unread = { why };
    }
  }

  return { draft: { ...held, name: held.name === "" ? defaults.name : held.name, provider, model }, unread };
}
