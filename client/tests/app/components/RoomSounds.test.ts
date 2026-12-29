import { describe, expect, test } from "bun:test";
import { computed, createSSRApp, h, ref, useTemplateRef, watch } from "vue";
import { renderToString } from "vue/server-renderer";

import { globalsRestoredAfter } from "../../support/globals";
import "../../support/render-page";

import type { Component } from "vue";
import type { FeedItem } from "../../../apps/web/app/domain/room";

// The sounds of a live talk that are no speech, as the server renders them (docs/web.md, 「Live talk」).

globalsRestoredAfter(["computed", "ref", "useAppConfig", "useI18n", "useTemplateRef", "watch"]);
Object.assign(globalThis, { computed, ref, useTemplateRef, watch, useAppConfig: () => ({ bmoUi: {} }), useI18n: () => ({ t: (key: string) => key }) });

const component = async (name: string): Promise<Component> =>
  ((await import(new URL(`../../../apps/web/app/components/${name}.vue`, import.meta.url).pathname)) as { default: Component }).default;

const RoomSounds = await component("RoomSounds");
const RoomSound = await component("RoomSound");

const sound = (id: string, over: Partial<FeedItem> = {}): FeedItem =>
  ({ key: `m${id}`, messageId: id, sounds: [{ code: "knock" }], look: { side: "left" }, ...over }) as FeedItem;

// The page as drawn, and the entries of each sound's menu in the order they stand.
async function drawn(props: Record<string, unknown>): Promise<{ html: string; menus: string[][] }> {
  const menus: string[][] = [];
  const app = createSSRApp({ render: () => h(RoomSounds, { selecting: false, ...props }) });

  app.config.globalProperties.$t = (key: string) => key;
  app.component("RoomSound", RoomSound);
  app.component("UIcon", { render: () => null });
  app.component("UBadge", { props: ["label"], render(this: { label: string }) { return h("span", this.label); } });
  app.component("UCollapsible", (_: unknown, { slots }: { slots: Record<string, (() => unknown) | undefined> }) => [slots.default?.(), h("section", slots.content?.() as never)]);
  app.component("UContextMenu", (menu: { items: { label: string }[] }, { slots }: { slots: { default?: () => unknown } }) => {
    menus.push(menu.items.map((item) => item.label));

    return slots.default?.();
  });
  (app.component("UContextMenu") as { props?: string[] }).props = ["items"];

  return { html: await renderToString(app), menus };
}

const kept = { id: 7 } as FeedItem["voiceNote"];
const line = [sound("1", { voiceNote: kept }), sound("2")];

describe("a line of sounds", () => {
  test("presses only the sound that kept its recording", async () => {
    const { html } = await drawn({ sounds: line });

    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html.slice(html.indexOf('data-message="m2"'))).not.toContain("<button");
  });

  test("is read as a row between bubbles and not inside one", async () => {
    expect((await drawn({ sounds: line })).html).toContain('data-message-id="1"');
    expect((await drawn({ sounds: line, inside: true })).html).not.toContain("data-message-id");
  });
});

describe("a device's speech", () => {
  const speech = (id: string, over: Partial<FeedItem> = {}): FeedItem =>
    sound(id, { sounds: [{ code: "speech" }] as FeedItem["sounds"], voiceNote: kept, look: { side: "right" } as FeedItem["look"], sentAt: 0, ...over });
  const restore = "room.action.sound_restore";

  test("is folded apart from the other sounds", async () => {
    const { html } = await drawn({ sounds: [speech("1"), sound("2")] });

    expect(html.indexOf('data-message="m2"')).toBeLessThan(html.indexOf("<section"));
    expect(html.indexOf('data-message="m1"')).toBeGreaterThan(html.indexOf("<section"));
  });

  test("is restored by the talk's own account alone, where it can be heard again", async () => {
    const offered = async (row: FeedItem, over: Record<string, unknown> = {}): Promise<boolean> =>
      (await drawn({ sounds: [row], writable: true, live: true, governs: true, ...over })).menus.flat().includes(restore);

    expect(await offered(speech("1"))).toBe(true);
    expect(await offered(speech("1"), { talking: true })).toBe(true);
    expect(await offered(speech("1", { look: { side: "left" } as FeedItem["look"] }))).toBe(false);
    expect(await offered(speech("1", { voiceNote: undefined }))).toBe(false);
    expect(await offered(sound("1", { voiceNote: kept, look: { side: "right" } as FeedItem["look"] }))).toBe(false);
    expect(await offered(speech("1"), { live: false })).toBe(false);
    expect(await offered(speech("1"), { writable: false })).toBe(false);
  });
});
