import { describe, expect, test } from "bun:test";

import { globalsRestoredAfter } from "../../support/globals";
import { FOUND, markFound, steppedHit } from "../../../apps/web/app/domain/room-find";

// Finding a phrase in a room (docs/web.md, the room screen's find): the room's hits are the receiver's, the step among
// them is the console's.

describe("a step among the hits", () => {
  test("starts at the newest, goes up to older and down to newer, and holds at the ends", () => {
    expect(steppedHit(3, null, -1)).toBe(2);
    expect(steppedHit(3, 2, -1)).toBe(1);
    expect(steppedHit(3, 0, -1)).toBe(0);
    expect(steppedHit(3, 1, 1)).toBe(2);
    expect(steppedHit(3, 2, 1)).toBe(2);
    expect(steppedHit(0, null, -1)).toBeNull();
  });
});

describe("the marks of a find", () => {
  globalsRestoredAfter(["useAppConfig", "document", "NodeFilter", "CSS", "Highlight"]);

  test("pass over the name on a chip standing aside", () => {
    const words = (textContent: string, aside: boolean) => ({ textContent, parentElement: { closest: (selector: string) => (aside && selector === "[data-aside]" ? {} : null) } });
    const nodes = [words("knock twice", false), words("knock", true)];
    const marked = new Map<string, { node: unknown }[]>();

    Object.assign(globalThis, {
      useAppConfig: () => ({ bmoUi: { locale: "en-US" } }),
      document: {
        createRange: () => ({
          node: null as unknown,
          setStart(node: unknown) {
            this.node = node;
          },
          setEnd() {}
        }),
        createTreeWalker: (_row: unknown, _what: unknown, filter: (node: unknown) => number) => {
          const kept = nodes.filter((node) => filter(node) === 1);

          return { nextNode: () => kept.shift() ?? null };
        }
      },
      NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
      CSS: { highlights: marked },
      Highlight: class extends Array<{ node: unknown }> {}
    });
    const root: object = { querySelectorAll: () => [{}] };
    const stands = (value: object): value is ParentNode => "querySelectorAll" in value;

    markFound(stands(root) ? root : null, "knock", () => false);

    expect([...marked.get(FOUND)!].map((range) => range.node)).toEqual([nodes[0]]);
  });
});
