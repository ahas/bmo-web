import { wholeWord, wordFill } from "./word-fill";
import { appUrl } from "./urls";

import type { ChipPlace, ChipState } from "./voice-chip-player";
import type { FeedItem } from "./room";
import type { WordMark, WordTimes } from "#shared/word-marks";
import type { Ref } from "vue";

// The words of the line that sounds, coloured as far as its sound has come by the browser's own highlights, so nothing
// of the drawn words changes (docs/web.md, the room screen's sound messages).

// The highlights the room's stylesheet colours: the words said, and the ones just reached, still coming in.
const SAID = "bmo-said";
const SAYING = "bmo-saying";
const FADE_MS = 150;

const BLOCK = "p,li,div,pre,blockquote,td,th,h1,h2,h3,h4,h5,h6";
// A word under a covered spoiler counts but is not coloured, which would show it.
const COVERED = ".tg-spoiler-closed, .markdown-spoiler:not([data-shown])";

interface Piece {
  node: Text;
  from: number;
}

function textNodes(element: HTMLElement): Text[] {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) nodes.push(node as Text);

  return nodes;
}

// The words as one text, a line break between blocks, and where each of its text nodes starts in it.
function read(words: readonly HTMLElement[]): { text: string; pieces: Piece[] } {
  const pieces: Piece[] = [];
  let text = "";
  let block: Element | null = null;

  // A button, a hidden part or a chip inside the words is left out; a sound's name, filled itself, stands inside both.
  const nodes = words.flatMap((element) =>
    textNodes(element).filter((node) => {
      const apart = node.parentElement?.closest("button, [hidden], [data-aside]");

      return !apart || !element.contains(apart);
    })
  );

  for (const node of nodes) {
    const own = node.parentElement?.closest(BLOCK) ?? null;

    if (text !== "" && (own !== block || node.previousSibling?.nodeName === "BR")) text += "\n";

    block = own;
    pieces.push({ node, from: text.length });
    text += node.data;
  }

  return { text, pieces };
}

function ranges(pieces: readonly Piece[], from: number, to: number): Range[] {
  return pieces.flatMap((piece) => {
    const start = Math.max(0, from - piece.from);
    const end = Math.min(piece.node.data.length, to - piece.from);

    if (start >= end || piece.node.parentElement?.closest(COVERED)) return [];

    const range = document.createRange();

    range.setStart(piece.node, start);
    range.setEnd(piece.node, end);

    return [range];
  });
}

function registry(): HighlightRegistry | null {
  return typeof CSS === "undefined" || CSS.highlights === undefined || typeof Highlight === "undefined" ? null : CSS.highlights;
}

function paint(held: HighlightRegistry, name: string, painted: Range[]): void {
  if (painted.length === 0) {
    held.delete(name);

    return;
  }

  const highlight = new Highlight(...painted);

  // Under a find's hits, which colour the words too.
  highlight.priority = -1;
  held.set(name, highlight);
}

export interface WordFillInput {
  // The line that sounds, and how.
  line: Ref<string | null>;
  state: Ref<ChipState | null>;
  place: () => ChipPlace | null;
  // The elements holding the line's words in order, and one that stands around them for as long as the screen does.
  words: (line: string) => readonly HTMLElement[];
  root: () => HTMLElement | null;
  marks: Ref<readonly WordMark[] | null>;
  // The sound's length in seconds where the player does not know it.
  seconds: () => number | null;
}

/** Fills the words of the line that sounds, held where its sound is held and taken off once it ends. */
export function useWordFill({ line, state, place, words, root, marks, seconds }: WordFillInput): void {
  let drawn: { first: HTMLElement; marks: readonly WordMark[] | null; text: string; pieces: Piece[]; fill: ReturnType<typeof wordFill> } | null = null;
  // Where the fill has stood lately, the newest last, so what it has just reached comes in softly.
  let trail: { end: number; at: number }[] = [];
  let painted = "";
  let frame = 0;
  let stale = false;
  let watched: MutationObserver | null = null;

  const clear = (): void => {
    const held = registry();

    held?.delete(SAID);
    held?.delete(SAYING);
    drawn = null;
    trail = [];
    painted = "";
  };

  const draw = (now: number): void => {
    const held = registry();
    const at = place();
    const elements = line.value === null ? [] : words(line.value);
    const first = elements[0];

    if (held === null || at === null || first === undefined) return clear();

    if (stale || drawn === null || drawn.first !== first || drawn.marks !== marks.value) {
      const { text, pieces } = read(elements);

      drawn = { first, marks: marks.value, text, pieces, fill: wordFill(text, marks.value) };
      painted = "";
      stale = false;
    }

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const reached = drawn.fill({ ...at, length: at.length ?? (at.sentences === null ? seconds() : null) });
    const end = still ? wholeWord(drawn.text, reached) : reached;

    // A sound gone back has nothing coming in past where it now stands.
    trail = trail.filter((one) => one.end <= end);

    if (trail.at(-1)?.end !== end) trail.push({ end, at: now });

    const soft = !still && state.value === "playing";
    const settled = soft ? trail.findLastIndex((one) => now - one.at >= FADE_MS) : trail.length - 1;

    if (settled > 0) trail = trail.slice(settled);

    const solid = settled < 0 ? 0 : trail[0]!.end;
    const key = `${solid}:${end}`;

    if (key === painted) return;

    painted = key;
    paint(held, SAID, ranges(drawn.pieces, 0, solid));
    paint(held, SAYING, ranges(drawn.pieces, solid, end));
  };

  const tick = (now: number): void => {
    frame = 0;
    draw(now);

    if (state.value === "playing") frame = requestAnimationFrame(tick);
  };

  const soon = (): void => {
    if (frame === 0 && line.value !== null) frame = requestAnimationFrame(tick);
  };

  const release = (): void => {
    cancelAnimationFrame(frame);
    frame = 0;
    watched?.disconnect();
    watched = null;
    clear();
  };

  watch(line, () => {
    release();

    const around = line.value === null ? null : root();

    if (around === null) return;

    watched = new MutationObserver(() => {
      stale = true;
      soon();
    });
    // The attributes are a spoiler being opened or covered.
    watched.observe(around, { childList: true, characterData: true, subtree: true, attributeFilter: ["data-shown", "class"] });
    soon();
  });
  watch([state, marks], soon);
  onScopeDispose(release);
}

interface Player {
  current: Ref<string | null>;
  toggle: (row: FeedItem) => void;
}

/** A press of a row's chip, which asks for a recording's word times beside playing it. */
export function useWordTimes(chatId: number, player: Player) {
  const marks = shallowRef<readonly WordMark[] | null>(null);
  const seconds = ref<number | null>(null);

  const press = (row: FeedItem): void => {
    const again = row.key === player.current.value;

    player.toggle(row);

    if (again) return;

    marks.value = null;
    seconds.value = row.voiceSeconds ?? null;

    // A heard sound has no words to time: its name fills evenly over the sound.
    if (row.sounds !== undefined || row.voiceNote === undefined || row.messageId === null) return;

    void $fetch<WordTimes>(appUrl(`/api/rooms/${chatId}/messages/${row.messageId}/word-times`))
      .then((times) => {
        if (player.current.value === row.key) marks.value = times.marks;
      })
      // The words then fill evenly over the sound, as where there are no times.
      .catch((error: unknown) => console.warn("word times:", error));
  };

  return { marks, seconds, press };
}
