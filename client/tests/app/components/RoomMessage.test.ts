import { describe, expect, test } from "bun:test";
import { computed, createSSRApp, defineComponent, h, inject, onBeforeUnmount, onMounted, onUnmounted, reactive, ref, useSlots, useTemplateRef, watch, watchEffect } from "vue";
import { renderToString } from "vue/server-renderer";

import { globalsRestoredAfter } from "../../support/globals";
import "../../support/render-page";

import { passageQuote, quotedMessage } from "../../../apps/web/app/domain/passage-quotes";

import type { Component } from "vue";
import type { MessagePlace } from "../../../apps/web/shared/types";
import type { MessageFragment } from "../../../apps/web/app/domain/message-fragments";

// A bubble's parts as the server renders them (docs/web.md, the room screen's messages).

// The quote's source line worded as a pack words it, so the message reads back as quoting.
const t = (key: string, params?: Record<string, unknown>) =>
  key.startsWith("room.message.quote_source") ? `from ${String(params?.name)} message "${String(params?.phrase)}" #${String(params?.id)}` : key;

const nuxt = {
  computed, inject, onBeforeUnmount, onMounted, onUnmounted, reactive, ref, useSlots, useTemplateRef, watch, watchEffect,
  useI18n: () => ({ t }),
  useState: (_: string, unset: () => unknown) => ref(unset()),
  useRoute: () => ({ query: {} }),
  useRouter: () => ({}),
  useUserSession: () => ({ session: ref({}) }),
  useRuntimeConfig: () => ({ public: {}, app: { baseURL: "/" } }),
  useAppConfig: () => ({ bmoUi: { locale: "en-US" } })
};

globalsRestoredAfter(Object.keys(nuxt));
Object.assign(globalThis, nuxt);

const Fragment = ((await import(new URL("../../../apps/web/app/components/MessageFragment.vue", import.meta.url).pathname)) as { default: Component }).default;

const PlaceCard = ((await import(new URL("../../../apps/web/app/components/MessagePlace.vue", import.meta.url).pathname)) as { default: Component }).default;

async function card(place: MessagePlace): Promise<string> {
  const app = createSSRApp({ render: () => h(PlaceCard, { place }) });

  app.config.globalProperties.$t = (key: string) => key;
  app.component("UIcon", { render: () => null });

  return renderToString(app);
}

describe("a place's card", () => {
  test("leads to the place on the map in a new tab, under the name and address a service gives it", async () => {
    const html = await card({ latitude: 37.5665, longitude: 126.978, live: false, title: "A venue", address: "1 Example Street" });

    expect(html).toContain('href="https://www.google.com/maps/search/?api=1&amp;query=37.5665,126.978" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain(">A venue</span>");
    expect(html).toContain(">1 Example Street</span>");
  });

  test("stands an unnamed place under what it is and its coordinates", async () => {
    const still = await card({ latitude: -33.8568, longitude: 151.2153, live: false });
    const moving = await card({ latitude: -33.8568, longitude: 151.2153, live: true });

    expect(still).toContain(">room.label.location</span>");
    expect(still).toContain(">-33.85680, 151.21530</span>");
    expect(moving).toContain(">room.label.location_live</span>");
  });
});

async function drawn(fragment: MessageFragment): Promise<string> {
  return renderToString(createSSRApp({ render: () => h(Fragment, { fragment, chatId: 1, messageId: "1", state: new Set<number>() }) }));
}

describe("an item number in a formatted bubble", () => {
  test("is a link to the item in the same tab, beside an address that opens in a new one", async () => {
    const html = await drawn({ kind: "words", text: "see Job#4984, not #77, at https://example.org/Job#14" });
    const links = html.match(/<a [^>]*>/g)!;

    expect(links).toHaveLength(2);
    expect(links[0]).toContain('href="?todo=4984" data-todo="4984"');
    expect(links[0]).not.toContain("target");
    expect(links[1]).toContain('href="https://example.org/Job#14" target="_blank"');
  });

  test("is left as written inside code or a link", async () => {
    expect(await drawn({ kind: "words", text: "Job#12", code: true })).not.toContain("<a ");
    expect(await drawn({ kind: "link", text: "", url: "https://example.org", children: [{ kind: "words", text: "Job#13" }] })).not.toContain("data-todo");
  });
});

const load = async (name: string): Promise<Component> => ((await import(new URL(`../../../apps/web/app/components/${name}.vue`, import.meta.url).pathname)) as { default: Component }).default;

// The bubble of one row, its sound chips stood in by the messages they are for.
async function bubble(item: Record<string, unknown>): Promise<string> {
  const Chips = defineComponent({ props: { sounds: { type: Array, required: true } }, setup: (chips) => () => (chips.sounds as { key: string }[]).map((sound) => h("i", `[${sound.key}]`)) });
  const Box = defineComponent({ setup: (_, { slots }) => () => h("div", Object.values(slots).map((slot) => slot?.({}))) });
  const app = createSSRApp({
    render: () => h(Message, { item: { key: "row", messageId: "9", look: { side: "left" }, pending: null, sentAt: 0, text: "", shownText: "", imageUrl: null, quote: null, ...item }, chatId: 1, selecting: false, selected: false, flashed: false, roving: false, place: { first: true, last: true } })
  });

  app.config.globalProperties.$t = (key: string) => key;
  app.config.warnHandler = () => {};
  app.component("RoomSoundChips", Chips);
  app.component("MessageText", await load("MessageText"));
  app.component("MessageFragment", Fragment);
  for (const name of ["UChatMessage", "UContextMenu", "RoomRowMenu"]) app.component(name, Box);

  return (await renderToString(app)).replace(/<!--.*?-->/g, "");
}

const Message = await load("RoomMessage");
const heard = (key: string) => ({ key, sounds: [{ code: "knock" }] });
const chips = (html: string): string[] => html.match(/\[m\d\]/g) ?? [];

describe("the sounds at a bubble's two ends", () => {
  const around = { before: [heard("m1")], after: [heard("m2")] };

  test("stand once where a voice note carries a caption", async () => {
    expect(chips(await bubble({ ...around, transcript: "Heard words", shownText: "A caption", text: "A caption" }))).toEqual(["[m1]", "[m2]"]);
  });

  test("stand against the typed words of a message that quotes a passage", async () => {
    const text = quotedMessage("Typed words", [passageQuote(t, "123", "agent-a", "The first line.", "first line", "why?")]);
    const html = await bubble({ ...around, shownText: text, text });

    expect(chips(html)).toEqual(["[m1]", "[m2]"]);
    expect(html).not.toContain("data-asides");
    expect(html).toMatch(/\[m1\].{0,800}Typed words.{0,100}\[m2\]/s);
  });
});
