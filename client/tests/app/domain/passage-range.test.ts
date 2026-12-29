import { describe, expect, test } from "bun:test";

import { useDocument } from "../component-mount";
import { passageRange } from "../../../apps/web/app/domain/passage-range";

useDocument();

describe("where a quoted passage stands", () => {
  test("is read across a chip standing aside, never in its name", () => {
    const words = document.createElement("p");

    words.innerHTML = 'One <span data-aside><span>Knock</span></span>two.';

    const range = passageRange(words, "One two.")!;

    expect([range.startContainer, range.startOffset, range.endContainer, range.endOffset]).toEqual([words.firstChild!, 0, words.lastChild!, 4]);
    expect(passageRange(words, "Knock")).toBeNull();
  });
});
