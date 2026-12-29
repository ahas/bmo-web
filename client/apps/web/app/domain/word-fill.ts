import type { ChipPlace, ChipSentence } from "./voice-chip-player";
import type { WordMark } from "#shared/word-marks";

// How far into a message's shown words its sound has come (docs/web.md, the room screen's sound messages).

type Span = { from: number; to: number } | null;

export const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const LETTER = /[\p{L}\p{N}]/u;

// Where the word stands with nothing but marks and spaces between it and the cursor.
function next(text: string, word: string, cursor: number): number {
  for (let at = cursor; at < text.length; at++) {
    if (text.startsWith(word, at)) return at;
    if (LETTER.test(String.fromCodePoint(text.codePointAt(at)!))) break;
  }

  return -1;
}

// Each word's place in the text, taken in order; null for one the text does not show, a link's hidden address say.
// A word found past other letters counts only where the word after it follows, so a hidden word that also stands
// later in the text does not carry the rest away.
function locate(text: string, words: readonly string[]): Span[] {
  let cursor = 0;

  return words.map((word, index) => {
    if (word === "") return null;

    let from = next(text, word, cursor);

    if (from < 0) {
      const far = text.indexOf(word, cursor);
      const after = words[index + 1];

      if (far < 0 || after === undefined || next(text, after, far + word.length) < 0) return null;

      from = far;
    }

    cursor = from + word.length;

    return { from, to: cursor };
  });
}

const starts = (text: string): number[] => [...graphemes.segment(text)].map((character) => character.index);

// The end of the first `share` of a stretch whose characters start at `at`, never inside a character.
const reach = (at: readonly number[], length: number, share: number): number => at[Math.max(0, Math.floor(share * at.length))] ?? length;

function part(text: string, { from, to }: { from: number; to: number }, share: number): number {
  return from + reach(starts(text.slice(from, to)), to - from, share);
}

function timed(text: string, marks: readonly WordMark[], spans: readonly Span[], milliseconds: number): number {
  if (milliseconds >= marks[marks.length - 1]!.end_ms) return text.length;

  let end = 0;

  for (const [index, mark] of marks.entries()) {
    const span = spans[index]!;

    if (milliseconds >= mark.end_ms) {
      end = span?.to ?? end;
      continue;
    }

    if (milliseconds >= mark.start_ms && span !== null) {
      const reached = part(text, span, (milliseconds - mark.start_ms) / (mark.end_ms - mark.start_ms));

      if (reached > span.from) end = reached;
    }

    break;
  }

  return end;
}

// A sentence is matched word by word, as the voice says a rewritten script: markup off, spacing and some words changed.
function sentenceSpans(text: string, sentences: readonly ChipSentence[]): Span[] {
  const words = sentences.map((sentence) => sentence.text.split(/\s+/).filter((word) => word !== ""));
  const spans = locate(text, words.flat());
  let taken = 0;

  return words.map((own) => {
    const found = spans.slice(taken, (taken += own.length)).filter((span) => span !== null);

    return found.length === 0 ? null : { from: found[0]!.from, to: found.at(-1)!.to };
  });
}

/** `end` moved on to the end of the word it stands inside, for a fill that moves a word at a time. */
export function wholeWord(text: string, end: number): number {
  if (end <= 0 || end >= text.length) return end;

  const word = new Intl.Segmenter(undefined, { granularity: "word" }).segment(text).containing(end)!;

  return word.isWordLike === true && word.index < end ? word.index + word.segment.length : end;
}

// A sentence still arriving has no length to share out yet, so the fill waits at its start rather than run ahead.
function spoken(sentences: readonly ChipSentence[], spans: readonly Span[], text: string, position: number): number {
  let end = 0;

  for (const [index, sentence] of sentences.entries()) {
    const span = spans[index]!;

    if (position < sentence.start) break;

    if (sentence.whole && position >= sentence.start + sentence.seconds) {
      end = span?.to ?? end;
      continue;
    }

    if (span !== null) end = sentence.whole ? part(text, span, (position - sentence.start) / sentence.seconds) : span.from;

    break;
  }

  return end;
}

/**
 * The offset in `text` the sound has come to, for each place it stands at: by the words' times, by each sentence's
 * sound where the line is said again, and evenly over the sound's length where there are neither.
 */
export function wordFill(text: string, marks: readonly WordMark[] | null): (place: Pick<ChipPlace, "position" | "length" | "sentences">) => number {
  const spans = marks === null ? [] : locate(text, marks.map((mark) => mark.text));
  const characters = starts(text);
  // A sentence's words never change once it stands, so they are found once for each number of sentences.
  let found: readonly Span[] = [];

  return ({ position, length, sentences }) => {
    if (sentences !== null) {
      if (length !== null && position >= length) return text.length;
      if (found.length !== sentences.length) found = sentenceSpans(text, sentences);

      return spoken(sentences, found, text, position);
    }

    if (marks !== null && marks.length > 0) return timed(text, marks, spans, position * 1000);

    return length === null || length <= 0 ? 0 : reach(characters, text.length, position / length);
  };
}
