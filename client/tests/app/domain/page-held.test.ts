import { expect, mock, test } from "bun:test";

import type { RouteLocationNormalized } from "vue-router";

// Whether a standing page may be drawn anew: only a screen staying across a move is held, and only by something that
// drawing it anew would lose.

mock.module("#console-shared", () => ({ shared: {} }));

const { pageHeld, screenStays } = await import("../../../apps/web/app/domain/page-held");

const route = (path: string, key?: string | ((route: RouteLocationNormalized) => string)) => ({ path, meta: { key } }) as unknown as RouteLocationNormalized;
const from = route("/unit-a/one", "unit-a");
const to = route("/unit-a/two", "unit-a");
const field = (over: object = {}) => ({ isConnected: true, isContentEditable: false, textContent: "", type: "text", value: "words", ...over });
const nothing = { talking: false, fields: [], media: false };

test("a screen stays only where both routes make one key", () => {
  const perPage = (at: RouteLocationNormalized) => at.path;

  expect(screenStays(to, from)).toBe(true);
  expect(screenStays(route("/unit-a/two", perPage), route("/unit-a/one", perPage))).toBe(false);
  expect(screenStays(route("/unit-a/one", perPage), route("/unit-a/one", perPage))).toBe(true);
  expect(screenStays(route("/unit-a/two"), route("/unit-a/one"))).toBe(false);
});

test("a staying screen is held by a live talk, by media and by typed words", () => {
  expect(pageHeld(to, from, nothing)).toBe(false);
  expect(pageHeld(to, from, { ...nothing, talking: true })).toBe(true);
  expect(pageHeld(to, from, { ...nothing, media: true })).toBe(true);
  expect(pageHeld(to, from, { ...nothing, fields: [field()] })).toBe(true);
  expect(pageHeld(to, from, { ...nothing, fields: [field({ type: undefined, value: undefined, isContentEditable: true, textContent: "words" })] })).toBe(true);
});

test("a field gone, emptied, searching or holding no words holds nothing", () => {
  const fields = [field({ isConnected: false }), field({ value: "  " }), field({ type: "search" }), field({ type: "checkbox", value: "on" })];

  expect(pageHeld(to, from, { ...nothing, fields })).toBe(false);
});

test("a screen drawn anew by the move anyway is not held", () => {
  expect(pageHeld(route("/unit-b", "unit-b"), from, { talking: true, fields: [field()], media: true })).toBe(false);
});
