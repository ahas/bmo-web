import { describe, expect, test } from "bun:test";

import { TODO_MESSAGE } from "../../../apps/web/app/domain/room-embed";
import { framedTodoOf } from "../../../apps/web/app/domain/todo-address";

// The item an embedded page hands the console framing it (docs/web.md, 「A room embedded」).

describe("the item a framed page hands up", () => {
  const own = "http://console.test";
  const handed = (item: unknown) => framedTodoOf({ kind: TODO_MESSAGE, item }, own, own);

  test("is the item the console's own origin names", () => {
    expect(handed(7)).toBe(7);
  });

  test("is none from another origin", () => {
    expect(framedTodoOf({ kind: TODO_MESSAGE, item: 7 }, "http://other.test", own)).toBeNull();
  });

  test("is none for a message of another kind, or no message at all", () => {
    expect(framedTodoOf({ kind: "bmo-room-back", item: 7 }, own, own)).toBeNull();
    expect(framedTodoOf(null, own, own)).toBeNull();
    expect(framedTodoOf("bmo-todo-open", own, own)).toBeNull();
  });

  test("is none for what names no item", () => {
    for (const item of [undefined, "7", 0, -7, 7.5, Number.MAX_SAFE_INTEGER + 1]) expect(handed(item)).toBeNull();
  });
});
