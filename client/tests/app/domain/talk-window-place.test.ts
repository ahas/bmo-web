import { describe, expect, it } from "bun:test";

import { restingAt, talkBounds } from "~/domain/talk-window-place";

const SIZE = { width: 288, height: 56 };
const CLEAR = { head: 64, foot: 0 };
const area = (width: number, height: number) => ({ left: 0, top: 0, width, height });

describe("where the small talk window stands", () => {
  it("first stands above the bar at the screen's foot", () => {
    const foot = { top: 700, bottom: 800, height: 100 };
    const at = restingAt(null, talkBounds(area(400, 800), null, [], [foot], CLEAR, SIZE));

    expect(at.top + SIZE.height).toBeLessThan(foot.top);
    expect(at.left + SIZE.width).toBeLessThan(400);
  });

  it("comes inside a screen grown smaller, and goes back as the screen grows again", () => {
    const spot = { side: "right" as const, top: 700 };
    const wide = talkBounds(area(1200, 900), area(1200, 900), [], [], CLEAR, SIZE);
    const small = talkBounds(area(360, 500), area(360, 500), [], [], CLEAR, SIZE);
    const inside = restingAt(spot, small);

    expect(inside.left + SIZE.width).toBeLessThan(360);
    expect(inside.top + SIZE.height).toBeLessThan(500);
    expect(restingAt(spot, wide).top).toBe(700);
  });
});
