import { wordFill } from "./word-fill";

// Where a line of a live talk's subtitles stands as it is said (docs/web.md, 「Live talk」).

/** How far a spoken line has sounded: `seconds` heard of `of`, null while its length is not known, `made` the seconds
 * of its sound received where told. */
export interface SpokenPlace {
  seconds: number;
  of: number | null;
  made: number | null;
  state: "saying" | "cut" | "whole";
}

/** A line's sound as a window follows it, its voice saying `pace` bytes a second. */
export interface SpokenSound {
  place: () => SpokenPlace;
  pace: number;
}

// UTF-8 bytes said in a second, before a voice has said a line whole.
const FIRST_PACE = 12;
// The shortest a line of the window stands before the next one.
export const LINE_MS = 700;

const encoder = new TextEncoder();

/** How fast a voice says, over the lines it said whole. */
export class Pace {
  private bytes = 0;
  private seconds = 0;

  heard(words: string, seconds: number): void {
    if (words === "" || seconds <= 0) return;

    this.bytes += encoder.encode(words).length;
    this.seconds += seconds;
  }

  get rate(): number {
    return this.seconds === 0 ? FIRST_PACE : this.bytes / this.seconds;
  }
}

/** The offset in `words` a line has been said to at each place it stands at, a length not yet known taken from the
 * voice's pace. */
export function spokenFill(words: string, pace: number): (place: SpokenPlace) => number {
  const fill = wordFill(words, null);
  const guessed = encoder.encode(words).length / pace;

  return ({ seconds, of, made, state }) => {
    if (state === "whole") return words.length;

    return fill({ position: seconds, length: of ?? Math.max(guessed, made ?? 0, seconds), sentences: null });
  };
}

/** A window's line and when it came to it. */
export interface ShownLine {
  line: number;
  since: number;
}

/** The line a window shows next: towards `spoken`, one line at a time and never back. Words with no place, `spoken`
 * null, are being received, whose `last` line shows at once. */
export function nextLine(shown: ShownLine | null, spoken: number | null, last: number, now: number): ShownLine {
  if (spoken === null) return { line: last, since: now };
  if (shown === null) return { line: spoken, since: now };
  if (spoken <= shown.line || now - shown.since < LINE_MS) return shown;

  return { line: shown.line + 1, since: now };
}
