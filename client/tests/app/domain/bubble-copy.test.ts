import { describe, expect, test } from "bun:test";

import { useDocument } from "../component-mount";
import { copyBubbleSelection } from "../../../apps/web/app/domain/bubble-copy";

useDocument();

describe("what a selection inside a bubble copies", () => {
  test("leaves out a chip standing aside", () => {
    const words = document.createElement("p");
    const copied = new Map<string, string>();

    words.innerHTML = 'One <span data-aside><span>Knock</span></span>two.';
    document.body.replaceChildren(words);
    document.getSelection()!.selectAllChildren(words);

    const event = { clipboardData: { setData: (kind: string, value: string) => copied.set(kind, value) }, preventDefault() {} };

    expect(copyBubbleSelection(event as unknown as ClipboardEvent, words)).toBe(true);
    expect(copied.get("text/plain")).toBe("One two.");
    expect(copied.get("text/html")).not.toContain("Knock");
  });
});
