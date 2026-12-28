import { describe, expect, test } from "bun:test";

import { wholeWord, wordFill } from "../../../apps/web/app/domain/word-fill";

// How far into a message's shown words its sound has come.

const mark = (text: string, start_ms: number, end_ms: number) => ({ text, start_ms, end_ms });
const at = (position: number, length: number | null = 10) => ({ position, length, sentences: null });
const shown = (text: string, end: number) => text.slice(0, end);

describe("the words filled by their times", () => {
  const text = "Come over, then.";
  const fill = wordFill(text, [mark("Come", 1000, 2000), mark("over", 2000, 3000), mark("then", 5000, 6000)]);
  const to = (seconds: number) => shown(text, fill(at(seconds)));

  test("move by characters inside a word and stop at a pause", () => {
    expect([to(0.5), to(1.5), to(2.5), to(3), to(4.9), to(5.5), to(6)]).toEqual(["", "Co", "Come ov", "Come over", "Come over", "Come over, th", text]);
  });

  test("go back as the sound goes back", () => {
    expect([to(5.5), to(1.5)]).toEqual(["Come over, th", "Co"]);
  });

  test("never cut a character in two, and pass a word said in no time", () => {
    const family = wordFill("a👨‍👩‍👧b c", [mark("a👨‍👩‍👧b", 0, 3000), mark("c", 3000, 3000), mark("x", 4000, 5000)]);

    expect(family(at(2.5))).toBe("a👨‍👩‍👧".length);
    expect(family(at(3.5))).toBe("a👨‍👩‍👧b c".length);
  });

  test("carry on past words the text does not show, one that stands later in it too", () => {
    const link = "See the page about docs today";
    const hidden = wordFill(link, [mark("See", 0, 1000), mark("the", 1000, 2000), mark("page", 2000, 3000), mark("docs", 3000, 4000), mark("about", 4000, 5000), mark("docs", 5000, 6000), mark("today", 6000, 7000)]);

    expect(shown(link, hidden(at(4)))).toBe("See the page");
    expect(shown(link, hidden(at(5)))).toBe("See the page about");
    expect(shown(link, hidden(at(6)))).toBe("See the page about docs");
  });
});

describe("the words filled with no times", () => {
  test("share the sound's length evenly, and wait while the length is unknown", () => {
    for (const marks of [null, []]) {
      const fill = wordFill("abcdefgh", marks);

      expect([fill(at(2, 8)), fill(at(8, 8)), fill(at(2, null))]).toEqual([2, 8, 0]);
    }
  });

  test("share each sentence of a line said again over its own sound", () => {
    const text = "Abcd. Efgh.";
    const fill = wordFill(text, null);
    const sentences = [
      { text: "Abcd.", start: 0, seconds: 5, whole: true },
      { text: "Efgh.", start: 6, seconds: 1, whole: false }
    ];
    const to = (position: number, length: number | null = null) => shown(text, fill({ position, length, sentences }));

    expect([to(2), to(5.5), to(6.8)]).toEqual(["Ab", "Abcd.", "Abcd. "]);
    sentences[1] = { text: "Efgh.", start: 6, seconds: 5, whole: true };
    expect([to(9), to(11, 11)]).toEqual(["Abcd. Efg", text]);
  });

  test("find a sentence the voice said in other spacing, and one after a sentence the text does not show", () => {
    const text = "Read  the\nnotes. 3 left. Then rest.";
    const fill = wordFill(text, null);
    const sentences = [
      { text: "Read the notes.", start: 0, seconds: 1, whole: true },
      { text: "Three remaining.", start: 1, seconds: 1, whole: true },
      { text: "Then rest.", start: 2, seconds: 1, whole: true }
    ];
    const to = (position: number) => shown(text, fill({ position, length: null, sentences }));

    expect([to(1), to(1.5), to(3)]).toEqual(["Read  the\nnotes.", "Read  the\nnotes.", text]);
  });
});

describe("a fill that moves a word at a time", () => {
  test("finishes the word it stands inside and leaves a boundary alone", () => {
    expect([0, 1, 4, 5, 8].map((end) => wholeWord("Come over.", end))).toEqual([0, 4, 4, 5, 9]);
  });
});
