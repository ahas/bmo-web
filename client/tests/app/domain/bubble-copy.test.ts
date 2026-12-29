import { describe, expect, test } from "bun:test";

import { useDocument } from "../component-mount";
import { copyBubbleSelection } from "../../../apps/web/app/domain/bubble-copy";

useDocument();

describe("what a selection inside a bubble copies", () => {
  test("leaves out a chip standing aside", () => {
    const words = document.createElement("p");

    words.innerHTML = 'One <span data-aside><span>Knock</span></span>two.';
    document.body.replaceChildren(words);
    document.getSelection()!.selectAllChildren(words);

    const copied = new DataTransfer();

    expect(copyBubbleSelection(new ClipboardEvent("copy", { clipboardData: copied }), words)).toBe(true);
    expect(copied.getData("text/plain")).toBe("One two.");
    expect(copied.getData("text/html")).not.toContain("Knock");
  });
});
