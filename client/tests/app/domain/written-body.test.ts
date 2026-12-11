import { describe, expect, test } from "bun:test";

import { isWritten } from "../../../apps/web/app/domain/written-body";

// A review entry or a stage report whose body holds no letter and no figure - the dash a unit writes in place of
// nothing - says nothing, and the place that holds it says so rather than drawing the mark as the account
// (docs/web.md, the TODO modal's section and "The work view").
describe("whether a body says anything", () => {
  test("a body holding a letter or a figure has been written", () => {
    expect(isWritten("The check was not run.")).toBe(true);
    // A letter of any script counts, not the Latin alphabet alone.
    expect(isWritten(`${String.fromCharCode(0x3b1, 0x3c0, 0x3bf)} OK`)).toBe(true);
    expect(isWritten("2 files changed")).toBe(true);
  });

  test("an empty body, or one of marks and spaces alone, has not", () => {
    expect(isWritten("")).toBe(false);
    expect(isWritten("   \n\t ")).toBe(false);
    expect(isWritten("-")).toBe(false);
    expect(isWritten(`${String.fromCharCode(0x2014)} ${String.fromCharCode(0x2026)} * `)).toBe(false);
  });
});
