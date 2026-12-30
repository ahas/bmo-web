import { clampTo, settledSide, useFloatingDrag } from "bmo-ui/app/domain/floating-drag";
import { keepPill, keptPill, pillBounds, stepOf, visibleBox, widthClass } from "bmo-ui/app/domain/floating-window";

import type { DragBounds, DragPoint } from "bmo-ui/app/domain/floating-drag";
import type { PillSpot, WindowFrame } from "bmo-ui/app/domain/floating-window";

// Where the small window of a live talk stands (docs/web.md, 「Live talk」): on a side of the page area at the height
// it was left at, between the bars at the area's head and foot.

const PAGE_AREA = "[data-page-area]";
const SCREEN_HEAD = "[data-screen-head]";
const SCREEN_FOOT = "[data-screen-foot]";

// The bars come with the screen, and the foot's grows with what is typed into it.
const MEASURE_MS = 500;

interface Bar {
  left: number;
  right: number;
  top: number;
  bottom: number;
  height: number;
}

interface Size {
  width: number;
  height: number;
}

/** The edges the window's top left corner may reach. `clear` is what stays free at the area's head and foot where no
 * bar is marked there: the title row and the phone's own bar. */
export function talkBounds(frame: WindowFrame, area: WindowFrame | null, heads: readonly Bar[], feet: readonly Bar[], clear: { head: number; foot: number }, size: Size): DragBounds {
  const box = area ?? frame;
  const end = box.top + box.height;
  const stands = (bar: Bar): boolean => bar.height > 0 && bar.top < end && bar.bottom > box.top && bar.left < box.left + box.width && bar.right > box.left;
  const top = Math.max(box.top + clear.head, ...heads.filter(stands).map((bar) => bar.bottom));
  const bottom = Math.min(end - clear.foot, ...feet.filter(stands).map((bar) => bar.top));

  return pillBounds(frame, { left: box.left, top, width: box.width, height: bottom - top }, 0, size);
}

/** Where a window left at `spot` stands within `bounds`; one never moved stands at the bottom right. */
export function restingAt(spot: PillSpot | null, bounds: DragBounds): DragPoint {
  return {
    left: spot?.side === "left" ? bounds.minLeft : Math.max(bounds.minLeft, bounds.maxLeft),
    top: clampTo(spot?.top ?? bounds.maxTop, bounds.minTop, bounds.maxTop)
  };
}

interface WindowParts {
  window: () => HTMLElement | null;
  // Hidden boxes as tall as what stays clear, read for their height in pixels.
  headClear: () => HTMLElement | null;
  footClear: () => HTMLElement | null;
}

/** The window's place while its component stands: `at` is null until first measured. */
export function useTalkWindowPlace(parts: WindowParts) {
  const at = ref<DragPoint | null>(null);
  // What was moved to while this window stood, which a browser that keeps nothing would otherwise forget.
  const moved = new Map<string, PillSpot>();
  let timer: ReturnType<typeof setInterval> | null = null;

  const keptAs = (): string => (widthClass(window.innerWidth) === "narrow" ? "talk-window-narrow" : "talk-window-wide");

  function bounds(): DragBounds | null {
    const element = parts.window();

    if (element === null) return null;

    const area = document.querySelector(PAGE_AREA);
    const bars = (within: ParentNode, mark: string): DOMRect[] => [...within.querySelectorAll(mark)].map((bar) => bar.getBoundingClientRect());
    const clear = { head: parts.headClear()?.offsetHeight ?? 0, foot: parts.footClear()?.offsetHeight ?? 0 };

    return talkBounds(visibleBox(), area?.getBoundingClientRect() ?? null, bars(area ?? document, SCREEN_HEAD), bars(document, SCREEN_FOOT), clear, { width: element.offsetWidth, height: element.offsetHeight });
  }

  const drag = useFloatingDrag({
    element: parts.window,
    begin: () => {
      const within = bounds();
      const box = parts.window()?.getBoundingClientRect();

      return within === null || box === undefined ? null : { from: { left: box.left, top: box.top }, bounds: within };
    },
    move: (to) => {
      at.value = to;
    },
    settle: (to, within, speed) => keep({ side: settledSide(to.left, parts.window()?.offsetWidth ?? 0, within, speed), top: Math.round(to.top) })
  });

  // Only what is shown is brought inside the bounds, so a height kept for a taller screen is not lost.
  function place(): void {
    // An empty box, its content drawn outside, has no size to place by.
    if (drag.dragging.value || parts.window()?.offsetHeight === 0) return;

    const within = bounds();

    if (within !== null) at.value = restingAt(moved.get(keptAs()) ?? keptPill(keptAs()), within);
  }

  function keep(spot: PillSpot): void {
    moved.set(keptAs(), spot);
    keepPill(keptAs(), spot);

    const within = bounds();

    if (within !== null) at.value = restingAt(spot, within);
  }

  // An arrow up or down moves it by a step; left or right moves it to that side.
  function press(event: KeyboardEvent): void {
    const step = stepOf(event.key, event.shiftKey);
    const within = bounds();

    if (step === null || within === null || at.value === null) return;

    event.preventDefault();

    const side = step.dx === 0 ? (moved.get(keptAs()) ?? keptPill(keptAs()))?.side ?? "right" : step.dx < 0 ? "left" : "right";

    keep({ side, top: Math.round(clampTo(at.value.top + step.dy, within.minTop, within.maxTop)) });
  }

  onMounted(() => {
    place();
    timer = setInterval(place, MEASURE_MS);
  });

  onBeforeUnmount(() => {
    if (timer !== null) clearInterval(timer);
  });

  return { at, grab: drag.grab, swallow: drag.swallow, dragging: drag.dragging, press, place };
}
