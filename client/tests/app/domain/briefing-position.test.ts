import { describe, expect, test } from "bun:test";

import { BRIEFING_POSITION_DEFAULT, movedTo, positionOf } from "../../../apps/web/app/domain/briefing-position";

// Where the briefing's player stands (docs/web.md, 「Messages」, the briefing's player), as the console keeps and moves
// it from the settings; where a drag settles is the player's own unit's, and its tests'.

describe("what the browser keeps", () => {
  test("the side and the height, read back as whole pixels", () => {
    expect(positionOf(JSON.stringify({ side: "left", top: 240.4 }))).toEqual({ side: "left", top: 240 });
  });

  test("nothing kept, or anything unreadable, is the first position: the bottom right", () => {
    expect(BRIEFING_POSITION_DEFAULT).toEqual({ side: "right", top: null });
    expect(positionOf(null)).toEqual(BRIEFING_POSITION_DEFAULT);
    expect(positionOf("{")).toEqual(BRIEFING_POSITION_DEFAULT);
    expect(positionOf(JSON.stringify({ side: "up", top: -30 }))).toEqual({ side: "right", top: 0 });
  });

  test("a place on the top or bottom edge, read back within the edge", () => {
    expect(positionOf(JSON.stringify({ side: "top", along: 0.25 }))).toEqual({ side: "top", along: 0.25 });
    expect(positionOf(JSON.stringify({ side: "bottom", along: 3 }))).toEqual({ side: "bottom", along: 1 });
    expect(positionOf(JSON.stringify({ side: "top" }))).toEqual({ side: "top", along: 0.5 });
  });
});

describe("moving to another edge", () => {
  test("left and right keep the height, top and bottom the place along the edge", () => {
    expect(movedTo({ side: "left", top: 240 }, "right")).toEqual({ side: "right", top: 240 });
    expect(movedTo({ side: "top", along: 0.2 }, "bottom")).toEqual({ side: "bottom", along: 0.2 });
  });

  test("crossing between them starts at the middle, or at the lowest place", () => {
    expect(movedTo({ side: "right", top: 240 }, "top")).toEqual({ side: "top", along: 0.5 });
    expect(movedTo({ side: "bottom", along: 0.2 }, "left")).toEqual({ side: "left", top: null });
  });
});
