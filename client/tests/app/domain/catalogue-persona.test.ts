import { describe, expect, test } from "bun:test";

import { personaPartName, personaText, unfilledPlaceholders } from "../../../apps/web/app/domain/catalogue-persona";

// A supervisor name no item may bear.
const FOREIGN = String.fromCodePoint(0xac00);

describe("a persona shared as a plugin item", () => {
  test("is filed under its supervisor's name where an item may bear it, else one made from the name", () => {
    expect(personaPartName("agent-a")).toBe("agent-a");
    expect(personaPartName(FOREIGN)).toBe("persona-eab080");
    expect(personaPartName("Agent_A")).toMatch(/^persona-[0-9a-f]+$/);
    expect(personaPartName(FOREIGN.repeat(40)).length).toBe(64);
  });

  test("is read back from the last version's source without its front matter", () => {
    const files = { "personas/agent-a/persona.md": "---\nname: agent-a\n---\nSpeak plainly.\n" };

    expect(personaText(files, "personas/agent-a")).toBe("Speak plainly.");
    expect(personaText({ "persona.md": "Speak plainly." }, "")).toBe("Speak plainly.");
    expect(personaText(files, "personas/other")).toBeNull();
  });

  test("names every placeholder left in it once", () => {
    expect(unfilledPlaceholders("{{owner.name}} and {{owner.name}} at {{home}}, {{Not One}}")).toEqual(["owner.name", "home"]);
  });
});
