import { expect, test } from "bun:test";

import { roomToAsk } from "../../../apps/web/app/domain/room-place";

const asking = { from: "/", framed: false, listed: [{ chatId: 7 }] };

test("a plain room address outside the list is asked, on the first entry too", () => {
  expect(roomToAsk({ path: "/rooms/5", query: { at: "9" } }, asking)).toBe(5);
  expect(roomToAsk({ path: "/rooms/-41", query: {} }, asking)).toBe(-41);
  expect(roomToAsk({ path: "/rooms/5", query: {} }, { ...asking, from: null })).toBe(5);
});

test("an embedded or framed page, a listed room, the same page and other addresses open as they stand", () => {
  expect(roomToAsk({ path: "/rooms/5", query: { embed: "1" } }, asking)).toBeNull();
  expect(roomToAsk({ path: "/rooms/5", query: {} }, { ...asking, framed: true })).toBeNull();
  expect(roomToAsk({ path: "/rooms/7", query: {} }, asking)).toBeNull();
  expect(roomToAsk({ path: "/rooms/5", query: {} }, { ...asking, from: "/rooms/5" })).toBeNull();

  for (const path of ["/rooms", "/rooms/5/more", "/rooms/five", "/desk/5"]) {
    expect(roomToAsk({ path, query: {} }, asking)).toBeNull();
  }
});
