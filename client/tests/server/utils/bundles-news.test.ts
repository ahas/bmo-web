import { expect, test } from "bun:test";

import { bundlesTeller } from "../../../apps/web/server/utils/bundles-news";
import { manifestOf } from "../../support/console-manifest";

import type { AttachedBundle } from "../../../apps/web/server/utils/console-manifests";

// The console's word that the screens attached changed (docs/web.md, 「Screens a unit brings」): said where what a
// list of screens is made from has moved since the last reading, and not otherwise.

function bundle(name: string): AttachedBundle {
  return { manifest: manifestOf(name, {}), unit: { address: "http://127.0.0.1:1", token: null }, words: {} };
}

test("the word is said once for each move of the list, and not for the same list in any order", () => {
  let said = 0;
  const tell = bundlesTeller(() => said++);
  const [a, b] = [bundle("unit-a"), bundle("unit-b")];
  const after = (bundles: AttachedBundle[], silent: AttachedBundle[], everyAnswered: boolean) => {
    said = 0;
    tell(bundles, silent, everyAnswered);

    return said;
  };

  expect(after([a], [], false)).toBe(1);
  expect(after([a], [], false)).toBe(0);
  expect(after([a, b], [], false)).toBe(1);
  expect(after([b, a], [], false)).toBe(0);
  // The last unit answers, bringing nothing.
  expect(after([a, b], [], true)).toBe(1);
  // A unit goes silent, and is then dropped from the list: the bundles attached are the same at both.
  expect(after([a], [b], true)).toBe(1);
  expect(after([a], [], true)).toBe(1);
  // A bundle's object changed in place is a move too.
  a.words = { en: { title: "a" } };
  expect(after([a], [], true)).toBe(1);
});
