import { describe, expect, test } from "bun:test";
import { computed, createSSRApp, h, useTemplateRef } from "vue";
import { renderToString } from "vue/server-renderer";

import { globalsRestoredAfter } from "../../support/globals";
import "../../support/render-page";

import type { Component } from "vue";
import type { FeedItem } from "../../../apps/web/app/domain/room";

// The sounds of a live talk that are no speech, as the server renders them (docs/web.md, 「Live talk」).

globalsRestoredAfter(["computed", "useI18n", "useTemplateRef"]);
Object.assign(globalThis, { computed, useTemplateRef, useI18n: () => ({ t: (key: string) => key }) });

const RoomSounds = ((await import(new URL("../../../apps/web/app/components/RoomSounds.vue", import.meta.url).pathname)) as { default: Component }).default;

const sound = (id: string, over: Partial<FeedItem> = {}): FeedItem =>
  ({ key: `m${id}`, messageId: id, sounds: [{ code: "knock" }], look: { side: "left" }, ...over }) as FeedItem;

async function drawn(inside: boolean): Promise<string> {
  const sounds = [sound("1", { voiceNote: { id: 7 } as FeedItem["voiceNote"] }), sound("2")];
  const app = createSSRApp({ render: () => h(RoomSounds, { sounds, inside, selecting: false }) });

  app.config.globalProperties.$t = (key: string) => key;
  app.component("UIcon", { render: () => null });
  app.component("UContextMenu", (_: unknown, { slots }: { slots: { default?: () => unknown } }) => slots.default?.());

  return renderToString(app);
}

describe("a line of sounds", () => {
  test("presses only the sound that kept its recording", async () => {
    const html = await drawn(false);

    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html.slice(html.indexOf('data-message="m2"'))).not.toContain("<button");
  });

  test("is read as a row between bubbles and not inside one", async () => {
    expect(await drawn(false)).toContain('data-message-id="1"');
    expect(await drawn(true)).not.toContain("data-message-id");
  });
});
