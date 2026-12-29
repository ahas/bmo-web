import type { Ref } from "vue";

// Where the briefing's player stands (docs/web.md, 「Messages」, the briefing's player): on one of the page area's four
// edges, kept in this browser. The player writes it as a drag settles and the settings screen as a choice is made.

export type BriefingSide = "left" | "right" | "top" | "bottom";

// On the left or right edge `top` is the height it was left at, in pixels from the top of the page area; null is where
// it first stands, as low as the page area lets it, above whatever bar stands at the screen's foot. On the top or
// bottom edge `along` is how far along the edge it was left, from 0 at the left end to 1 at the right.
export type BriefingPosition = { side: "left" | "right"; top: number | null } | { side: "top" | "bottom"; along: number };

export const BRIEFING_POSITION_DEFAULT: BriefingPosition = { side: "right", top: null };

const POSITION_KEY = "bmo-web.briefing-player";
const POSITION_STATE = "bmo-briefing-position";

/** The position moved to another edge, keeping what the two edges share. */
export function movedTo(position: BriefingPosition, side: BriefingSide): BriefingPosition {
  if (side === "top" || side === "bottom") {
    return { side, along: "along" in position ? position.along : 0.5 };
  }

  return { side, top: "top" in position ? position.top : null };
}

/**
 * A top or bottom place set in percent from the edge's left end; an empty one is the middle. The percent the place
 * already rounds to leaves it as it is, so a dragged fraction is not written over.
 */
export function slidTo(
  position: Extract<BriefingPosition, { along: number }>,
  percent: number | null | undefined
): BriefingPosition {
  if (percent === Math.round(position.along * 100)) {
    return position;
  }

  return { side: position.side, along: Math.min(100, Math.max(0, percent ?? 50)) / 100 };
}

export function positionOf(raw: string | null): BriefingPosition {
  try {
    const parsed: unknown = raw === null ? null : JSON.parse(raw);

    if (parsed === null || typeof parsed !== "object") {
      return BRIEFING_POSITION_DEFAULT;
    }

    const held = parsed as { side?: unknown; top?: unknown; along?: unknown };

    if (held.side === "top" || held.side === "bottom") {
      const along = typeof held.along === "number" && Number.isFinite(held.along) ? Math.min(1, Math.max(0, held.along)) : 0.5;

      return { side: held.side, along };
    }

    return {
      side: held.side === "left" ? "left" : "right",
      top: typeof held.top === "number" && Number.isFinite(held.top) ? Math.max(0, Math.round(held.top)) : null
    };
  } catch {
    return BRIEFING_POSITION_DEFAULT;
  }
}

// The position kept in this browser, read once the player is on the page and written each time a drag settles.
export function useBriefingPosition(): { position: Ref<BriefingPosition>; keep: (next: BriefingPosition) => void } {
  const position = useState<BriefingPosition>(POSITION_STATE, () => BRIEFING_POSITION_DEFAULT);

  onMounted(() => {
    try {
      position.value = positionOf(window.localStorage.getItem(POSITION_KEY));
    } catch {
      // A browser that keeps nothing shows the player where it first stands.
    }
  });

  function keep(next: BriefingPosition): void {
    position.value = next;

    try {
      window.localStorage.setItem(POSITION_KEY, JSON.stringify(next));
    } catch {
      // A browser that refuses storage still keeps the player where it was left for this visit.
    }
  }

  return { position, keep };
}
