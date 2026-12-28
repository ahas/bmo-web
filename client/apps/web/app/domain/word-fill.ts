import type { ChipPlace, ChipSentence } from "./voice-chip-player";
import type { WordMark } from "#shared/word-marks";

// How far into a message's shown words its sound has come (docs/web.md, 「소리 듣기」).

type Span = { from: number; to: number } | null;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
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

// The end of the first `share` of a stretch of the text, never inside a character.
function part(text: string, from: number, to: number, share: number): number {
  const characters = [...graphemes.segment(text.slice(from, to))];
  const reached = characters[Math.max(0, Math.floor(share * characters.length))];

  return reached === undefined ? to : from + reached.index;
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
      const reached = part(text, span.from, span.to, (milliseconds - mark.start_ms) / (mark.end_ms - mark.start_ms));

      if (reached > span.from) end = reached;
    }

    break;
  }

  return end;
}

// A sentence still arriving has no length to share out yet, so the fill waits at its start rather than run ahead.
function spoken(text: string, sentences: readonly ChipSentence[], position: number): number {
  const spans = locate(text, sentences.map((sentence) => sentence.text));
  let end = 0;

  for (const [index, sentence] of sentences.entries()) {
    const span = spans[index]!;

    if (position < sentence.start) break;

    if (sentence.whole && position >= sentence.start + sentence.seconds) {
      end = span?.to ?? end;
      continue;
    }

    if (span !== null) end = sentence.whole ? part(text, span.from, span.to, (position - sentence.start) / sentence.seconds) : span.from;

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

  return ({ position, length, sentences }) => {
    if (sentences !== null) return length !== null && position >= length ? text.length : spoken(text, sentences, position);
    if (marks !== null && marks.length > 0) return timed(text, marks, spans, position * 1000);

    return length === null || length <= 0 ? 0 : part(text, 0, text.length, position / length);
  };
}
