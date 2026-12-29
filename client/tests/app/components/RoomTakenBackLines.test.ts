import { describe, expect, test } from "bun:test";
import { defineComponent, h } from "vue";

import { load, mounted, press, useDocument } from "../component-mount";

import type { FeedItem } from "../../../apps/web/app/domain/room";

// The lines taken back inside a bubble (docs/web.md, 「Live talk」).

useDocument();

const RoomTakenBackLines = await load("RoomTakenBackLines");

// The library's fold: a press on its trigger toggles it, ahead of the trigger's own handler, and its content stands only
// while open.
const UCollapsible = defineComponent({
  props: { open: Boolean },
  emits: ["update:open"],
  setup: (props, { slots, emit }) => () =>
    h("div", { onClickCapture: () => emit("update:open", !props.open) }, [slots.default?.(), props.open ? slots.content?.() : null])
});

const lines = (...texts: (string | undefined)[]): FeedItem[] => texts.map((takenBackText, at) => ({ key: `m${at}`, takenBack: true, takenBackText }) as FeedItem);
const drawn = (held: FeedItem[]): HTMLElement => mounted(() => h(RoomTakenBackLines, { lines: held, selecting: false }), { UCollapsible });

describe("lines taken back", () => {
  test("show their words only while opened", async () => {
    const root = drawn(lines("dropped one", "dropped two"));

    expect(root.textContent).not.toContain("dropped");
    await press(root.querySelector("button"));
    expect([...root.querySelectorAll("p")].map((line) => line.textContent)).toEqual(["dropped one", "dropped two"]);
    await press(root.querySelector("button"));
    expect(root.textContent).not.toContain("dropped");
  });

  test("with no words kept are no button", () => {
    expect(drawn(lines(undefined)).querySelector("button")).toBeNull();
  });
});
