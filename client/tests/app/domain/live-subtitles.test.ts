import { describe, expect, test } from "bun:test";

import { LINE_MS, nextLine, Pace, spokenFill } from "../../../apps/web/app/domain/live-subtitles";

import type { ShownLine, SpokenPlace } from "../../../apps/web/app/domain/live-subtitles";

// The window's lines, each this many characters wide.
const WIDTH = 10;
// Hangul syllables are built from their code points.
const TEXTS = { latin: "abcde ".repeat(20), hangul: `${String.fromCharCode(0xac00, 0xb098, 0xb2e4, 0xb77c, 0xb9c8)} `.repeat(20) };

const lineAt = (offset: number, words: string): number => Math.floor(Math.min(offset, words.length - 1) / WIDTH);

// Every line the window stands at, looked at each tenth of a second, `placeAt` telling the sound's place then.
function shownLines(words: string, placeAt: (seconds: number) => SpokenPlace, until: number): number[] {
  const lines: number[] = [];
  let shown: ShownLine | null = null;

  for (let now = 0; now <= until * 1000; now += 100) {
    shown = nextLine(shown, lineAt(spokenFill(words, 12)(placeAt(now / 1000)), words), lineAt(words.length, words), now);
    if (shown.line !== lines.at(-1)) lines.push(shown.line);
  }

  return lines;
}

const every = (words: string): number[] => Array.from({ length: lineAt(words.length, words) + 1 }, (_, line) => line);

describe("a subtitle window following a spoken line", () => {
  test("shows every line in turn, in any script, whether its length is known or learnt late", () => {
    for (const words of Object.values(TEXTS)) {
      const known = shownLines(words, (seconds) => ({ seconds, of: 20, made: 20, state: seconds < 20 ? "saying" : "whole" }), 25);
      // The estimate runs ahead of the length learnt at 5 s, and the window does not go back to it.
      const late = shownLines(words, (seconds) => ({ seconds, of: seconds < 5 ? null : 60, made: null, state: "saying" }), 70);

      expect(known).toEqual(every(words));
      expect(late).toEqual(every(words));
    }
  });

  test("stops where the line was cut, and reaches the end of one said whole sooner than guessed", () => {
    const words = TEXTS.latin;
    const cut = shownLines(words, (seconds) => ({ seconds: Math.min(seconds, 5), of: 20, made: 20, state: seconds < 5 ? "saying" : "cut" }), 30);
    const whole = shownLines(words, (seconds) => ({ seconds: Math.min(seconds, 1), of: null, made: null, state: seconds < 1 ? "saying" : "whole" }), 30);

    expect(cut.at(-1)).toBe(lineAt(words.length / 4, words));
    expect(whole).toEqual(every(words));
  });

  test("moves at most one line in its time, starts where the sound is, and shows words being received at their end", () => {
    const at = { line: 2, since: 0 };

    expect(nextLine(at, 9, 9, LINE_MS - 1)).toEqual(at);
    expect(nextLine(at, 9, 9, LINE_MS).line).toBe(3);
    expect(nextLine(null, 4, 9, 0).line).toBe(4);
    expect(nextLine(at, null, 9, 1).line).toBe(9);
  });

  test("is guessed at by the pace of the lines the voice said whole, and never past the sound received", () => {
    const pace = new Pace();
    const words = "a".repeat(100);

    expect(spokenFill(words, pace.rate)({ seconds: 1, of: null, made: null, state: "saying" })).toBe(12);
    pace.heard(words, 4);
    expect(spokenFill(words, pace.rate)({ seconds: 1, of: null, made: null, state: "saying" })).toBe(25);
    expect(spokenFill(words, pace.rate)({ seconds: 1, of: null, made: 10, state: "saying" })).toBe(10);
  });
});
