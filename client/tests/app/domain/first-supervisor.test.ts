import { describe, expect, test } from "bun:test";

import { draftComplete, filledDraft, personaChosen } from "../../../apps/web/app/domain/first-supervisor";
import { EMPTY_DRAFT } from "../../../apps/web/shared/guide";

const models: Record<string, string[]> = { "road-a": ["a-1", "a-2"], "road-b": ["b-1"], registered: ["registered::mine", "registered::other"] };
const modelsOf = async (provider: string): Promise<string[]> => models[provider] ?? [];
const defaults = { name: "Keeper", answering: ["road-a", "road-b"], road: null };

describe("what the first supervisor is made from before anything is chosen", () => {
  test("the name given, the road just connected and a model it holds", async () => {
    const filled = await filledDraft(null, { ...defaults, road: "road-b" }, modelsOf);

    expect(filled).toEqual({ draft: { ...EMPTY_DRAFT, name: "Keeper", provider: "road-b", model: "b-1" }, unread: null });
    expect(draftComplete(filled.draft, defaults.answering)).toBe(true);
  });

  test("a registration just connected is its own model", async () => {
    const filled = await filledDraft(null, { ...defaults, answering: ["registered"], road: "registered::other" }, modelsOf);

    expect(filled.draft.model).toBe("registered::other");
  });

  test("a choice that still stands is kept", async () => {
    const held = { ...EMPTY_DRAFT, name: "Mine", provider: "road-a", model: "a-2", persona: "own" as const, personaText: "Calm." };

    expect((await filledDraft(held, { ...defaults, road: "road-b" }, modelsOf)).draft).toEqual(held);
  });

  test("a provider that answers no longer gives way, and its model with it", async () => {
    const held = { ...EMPTY_DRAFT, name: "Mine", provider: "gone", model: "g-1" };

    expect(draftComplete(held, defaults.answering)).toBe(false);
    expect((await filledDraft(held, defaults, modelsOf)).draft).toEqual({ ...held, provider: "road-a", model: "a-1" });
  });

  test("models that cannot be read leave the name and the provider, and a later reading fills the model", async () => {
    const why = new Error("unread");
    const filled = await filledDraft(null, defaults, () => Promise.reject(why));

    expect(filled).toEqual({ draft: { ...EMPTY_DRAFT, name: "Keeper", provider: "road-a" }, unread: { why } });
    expect((await filledDraft(filled.draft, defaults, modelsOf)).draft.model).toBe("a-1");
  });
});

test("a persona is chosen once the kind picked holds what it speaks in", () => {
  expect(personaChosen(EMPTY_DRAFT)).toBe(true);
  expect(personaChosen({ ...EMPTY_DRAFT, persona: "own", personaItem: "voices-1" })).toBe(false);
  expect(personaChosen({ ...EMPTY_DRAFT, persona: "own", personaText: "Speak briefly." })).toBe(true);
  expect(personaChosen({ ...EMPTY_DRAFT, persona: "marketplace", personaText: "Speak briefly." })).toBe(false);
  expect(personaChosen({ ...EMPTY_DRAFT, persona: "marketplace", personaItem: "voices-1" })).toBe(true);
});
