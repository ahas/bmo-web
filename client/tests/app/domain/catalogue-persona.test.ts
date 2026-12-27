import { describe, expect, test } from "bun:test";

import { personaText, unfilledPlaceholders } from "../../../apps/web/app/domain/catalogue-persona";

describe("a persona shared as a plugin item", () => {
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
