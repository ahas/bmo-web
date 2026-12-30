import { describe, expect, it } from "bun:test";

import { restingAt, talkBounds } from "../../../apps/web/app/domain/talk-window-place";

const SIZE = { width: 288, height: 56 };
const CLEAR = { head: 64, foot: 0 };
const area = (width: number, height: number) => ({ left: 0, top: 0, width, height });

describe("where the small talk window stands", () => {
  it("first stands above the bar at the screen's foot", () => {
    const foot = { left: 0, right: 400, top: 700, bottom: 800, height: 100 };
    const at = restingAt(null, talkBounds(area(400, 800), null, [], [foot], CLEAR, SIZE));

    expect(at.top + SIZE.height).toBeLessThan(foot.top);
    expect(at.left + SIZE.width).toBeLessThan(400);
  });

  it("stands above a foot over the page area and takes no notice of one beside it", () => {
    const page = { left: 280, top: 0, width: 900, height: 900 };
    const beside = { left: 0, right: 270, top: 700, bottom: 900, height: 200 };
    const over = { left: 0, right: 288, top: 700, bottom: 900, height: 200 };

    expect(talkBounds(area(1200, 900), page, [], [beside], CLEAR, SIZE).maxTop).toBeGreaterThan(beside.top);
    expect(talkBounds(area(1200, 900), page, [], [over], CLEAR, SIZE).maxTop + SIZE.height).toBeLessThan(over.top);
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
