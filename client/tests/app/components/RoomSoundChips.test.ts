import { describe, expect, test } from "bun:test";
import { defineComponent, h } from "vue";

import { load, mounted, press, useDocument } from "../component-mount";

import type { FeedItem } from "../../../apps/web/app/domain/room";

// The sounds of a live talk that are no speech, as the chips between a bubble's letters (docs/web.md, 「Live talk」).

useDocument();

const RoomSoundChips = await load("RoomSoundChips");
const RoomSoundChip = await load("RoomSoundChip");

const sound = (id: string, over: Partial<FeedItem> = {}): FeedItem =>
  ({ key: `m${id}`, messageId: id, sounds: [{ code: "knock" }], look: { side: "left" }, ...over }) as FeedItem;

// The chips as drawn, and the entries of each sound's menu in the order they stand.
function drawn(props: Record<string, unknown>): { root: HTMLElement; menus: string[][] } {
  const menus: string[][] = [];
  const UContextMenu = defineComponent({
    props: { items: { type: Array, required: true } },
    setup: (menu, { slots }) => () => {
      menus.push((menu.items as { label: string }[]).map((item) => item.label));

      return slots.default?.();
    }
  });

  return { root: mounted(() => h(RoomSoundChips, { selecting: false, ...props }), { RoomSoundChip, UContextMenu }), menus };
}

const chip = (root: HTMLElement, id: string): HTMLElement | null => root.querySelector(`[data-message="m${id}"]`);
const fold = (root: HTMLElement): Element | null => root.querySelector("[data-device-speech] > button");

const kept = { id: 7 } as FeedItem["voiceNote"];

describe("sound chips", () => {
  test("press only the sound that kept its recording", () => {
    const { root } = drawn({ sounds: [sound("1", { voiceNote: kept }), sound("2")] });

    expect(chip(root, "1")!.querySelector("button")).not.toBeNull();
    expect(chip(root, "2")!.querySelector("button")).toBeNull();
  });
});

describe("a device's speech", () => {
  const speech = (id: string, over: Partial<FeedItem> = {}): FeedItem =>
    sound(id, { sounds: [{ code: "speech" }] as FeedItem["sounds"], voiceNote: kept, look: { side: "right" } as FeedItem["look"], sentAt: 0, ...over });
  const restore = "room.action.sound_restore";

  test("is folded under one chip apart from the other sounds", async () => {
    const { root } = drawn({ sounds: [speech("1"), sound("2")] });

    expect([chip(root, "1"), chip(root, "2") === null]).toEqual([null, false]);
    await press(fold(root));
    expect(chip(root, "1")).not.toBeNull();
    await press(fold(root));
    expect(chip(root, "1")).toBeNull();
  });

  test("is restored by the talk's own account alone, where it can be heard again", () => {
    const offered = (row: FeedItem, over: Record<string, unknown> = {}): boolean =>
      drawn({ sounds: [row], flashed: row.key, writable: true, live: true, governs: true, ...over }).menus.flat().includes(restore);

    expect(offered(speech("1"))).toBe(true);
    expect(offered(speech("1"), { talking: true })).toBe(true);
    expect(offered(speech("1", { look: { side: "left" } as FeedItem["look"] }))).toBe(false);
    expect(offered(speech("1", { voiceNote: undefined }))).toBe(false);
    expect(offered(sound("1", { voiceNote: kept, look: { side: "right" } as FeedItem["look"] }))).toBe(false);
    expect(offered(speech("1"), { live: false })).toBe(false);
    expect(offered(speech("1"), { writable: false })).toBe(false);
  });
});
