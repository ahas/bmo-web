import { describe, expect, test } from "bun:test";

import { choiceChange } from "../../../apps/web/app/domain/supervisor-choices";

describe("what a supervisor's choices save", () => {
  test("is the kinds that moved alone, its own again as null", () => {
    const held = { persona: "plugin/persona", voice: "" };

    expect(choiceChange(held, held)).toEqual({});
    expect(choiceChange({ persona: "", voice: "" }, held)).toEqual({ persona: null });
    expect(choiceChange({ persona: "plugin/persona", voice: "mine" }, held)).toEqual({ voice: "mine" });
  });
});
