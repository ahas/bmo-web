import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";

import { globalsRestoredAfter } from "../../support/globals";
import "../../support/render-page";
import { createApp } from "../document-app";

import type { Component } from "vue";

// The two pages a talk is reached by from outside its room (docs/web.md, 「The talk of several」): neither sends a
// person or a request anywhere before a press. Each is mounted with the card, the library's controls and the network
// stood in for.

const TOKEN = "5a".repeat(32);
const LINK = `https://talk.example.test/bmo/talk/${TOKEN}`;

const own: { path: string; body: unknown }[] = [];
const abroad: string[] = [];
const left: string[] = [];
let connection = "on";
let elsewhere: (address: string, init: RequestInit) => Response = () => new Response("");
let query: Record<string, string> = {};
let params: Record<string, string> = {};
let meta: Record<string, unknown> = {};

const realFetch = globalThis.fetch;

globalsRestoredAfter(["computed", "ref", "reactive", "watch", "onMounted", "onBeforeUnmount", "useI18n", "useState", "useRoute", "useUserSession", "useRuntimeConfig", "useRequestFetch", "useFetch", "navigateTo", "definePageMeta", "$fetch"]);

async function $fetch(path: string, options?: { body?: unknown }): Promise<unknown> {
  own.push({ path, body: options?.body });
  if (path.endsWith("/api/talk-ready")) return { connection };
  if (path === "/api/me/sections") return [{ section: "rooms", read: true, write: true }];

  return { chatId: -5, seat: 1, groupTalk: { talkId: 5, seats: [] } };
}

Object.assign(globalThis, {
  computed,
  ref,
  reactive,
  watch,
  onMounted,
  onBeforeUnmount,
  $fetch,
  useI18n: () => ({ t: (key: string) => key }),
  useState: <T>(_: string, made: () => T) => ref(made()),
  useRoute: () => ({ query, params }),
  useUserSession: () => ({ user: ref({ id: 2, name: "tester" }) }),
  useRuntimeConfig: () => ({ app: { baseURL: "/bmo/" } }),
  useRequestFetch: () => $fetch,
  useFetch: () => ({ error: ref(null) }),
  navigateTo: async () => {},
  definePageMeta: (given: Record<string, unknown>) => (meta = given)
});

const passed = (tag: string) => defineComponent({ setup: (_, { slots }) => () => h(tag, slots.default?.()) });
const STANDINS: Record<string, Component> = {
  LinkedTalk: defineComponent({
    setup: (_, { slots }) => () => h("div", slots.default?.({ state: { stage: "off" }, join: (seating: () => Promise<unknown>) => seating() }))
  }),
  UButton: defineComponent({ inheritAttrs: false, props: { label: String }, setup: (props, { attrs }) => () => h("button", attrs, props.label) }),
  UInput: defineComponent({
    props: { modelValue: { type: String, default: "" } },
    emits: ["update:modelValue"],
    setup: (props, { emit }) => () => h("input", { value: props.modelValue, onInput: (event: Event) => emit("update:modelValue", (event.target as HTMLInputElement).value) })
  }),
  UForm: defineComponent({ emits: ["submit"], setup: (_, { slots, emit }) => () => h("form", { onSubmit: () => emit("submit") }, slots.default?.()) }),
  UFormField: passed("div"),
  UCheckbox: passed("div"),
  USeparator: passed("hr"),
  UCollapsible: defineComponent({ setup: (_, { slots }) => () => h("div", [slots.default?.(), slots.content?.()]) }),
  UAlert: defineComponent({ props: { description: String }, setup: (props) => () => h("p", props.description) })
};

const page = async (name: string): Promise<Component> => ((await import(new URL(`../../../apps/web/app/pages/${name}.vue`, import.meta.url).pathname)) as { default: Component }).default;
const outcome = ((await import(new URL("../../../apps/web/app/components/TalkServerOutcome.vue", import.meta.url).pathname)) as { default: Component }).default;

beforeAll(() => {
  GlobalRegistrator.register({ url: `https://console.example.test/bmo/talk/${TOKEN}` });
  Object.defineProperty(window.location, "assign", { configurable: true, value: (to: string) => left.push(to) });
  globalThis.fetch = (async (address: string, init: RequestInit) => {
    abroad.push(address);

    return elsewhere(address, init);
  }) as typeof fetch;
});
afterAll(async () => {
  globalThis.fetch = realFetch;
  await GlobalRegistrator.unregister();
});
beforeEach(() => {
  own.length = 0;
  abroad.length = 0;
  left.length = 0;
  connection = "on";
});

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await nextTick();
};

async function mounted(name: string): Promise<HTMLElement> {
  const Page = await page(name);
  const app = createApp({ render: () => h(Page) });
  const root = document.createElement("div");

  app.config.globalProperties.$t = (key: string) => key;
  for (const [standin, component] of Object.entries({ ...STANDINS, TalkServerOutcome: outcome })) app.component(standin, component);
  document.body.replaceChildren(root);
  app.mount(root);
  await settled();

  return root;
}

const button = (root: HTMLElement, label: string) => [...root.querySelectorAll("button")].find((one) => one.textContent === `room.action.${label}`)!;

async function press(element: Element): Promise<void> {
  element.dispatchEvent(new Event("click", { bubbles: true }));
  await settled();
}

describe("the arrival page", () => {
  test("opens to every signed-in login", async () => {
    query = { link: LINK };
    await mounted("talk/move");

    expect(meta).toEqual({ layout: false, everyLogin: true });
  });

  test("asks the link's server nothing before the press, then joins by the code it gives", async () => {
    query = { text: `Join us: ${LINK}` };
    elsewhere = () => Response.json({ code: "code-a" });
    const root = await mounted("talk/move");

    expect(abroad).toEqual([]);
    await press(button(root, "talk_join"));

    expect(abroad).toEqual([`${LINK.replace("/talk/", "/api/talk-links/")}/moves`]);
    expect(own.at(-1)).toEqual({ path: "/bmo/api/rooms/live-join", body: { code: "code-a" } });
  });

  test("holds the join where this server's connection is off, and keeps the way in as a visitor", async () => {
    query = { link: LINK };
    connection = "off";
    const root = await mounted("talk/move");

    expect(button(root, "talk_join").hasAttribute("disabled")).toBe(true);
    expect(button(root, "talk_guest").getAttribute("to")).toBe(LINK);
    expect(root.textContent).toContain("room.error.talk_server_off");
  });
});

describe("the link page", () => {
  async function typed(address: string): Promise<HTMLElement> {
    params = { token: TOKEN };
    query = {};
    const root = await mounted("talk/[token]");
    const [name, server] = root.querySelectorAll("input");

    name!.value = "visitor";
    name!.dispatchEvent(new Event("input"));
    server!.value = address;
    server!.dispatchEvent(new Event("input"));
    await settled();
    expect(abroad).toEqual([]);
    root.querySelectorAll("form")[1]!.dispatchEvent(new Event("submit", { cancelable: true }));
    await settled();

    return root;
  }

  test("goes to a server that says it can join, carrying this link and keeping no address unasked", async () => {
    elsewhere = () => Response.json({ connection: "on" });
    await typed("own.example.test/bmo");

    expect(left).toEqual([`https://own.example.test/bmo/talk/move?link=${encodeURIComponent(`https://console.example.test/bmo/talk/${TOKEN}`)}`]);
    expect(window.localStorage.length).toBe(0);
  });

  test("stays where the server cannot, says why, and still takes the visitor in", async () => {
    elsewhere = () => Response.json({ connection: "off" });
    const root = await typed("own.example.test/bmo");

    expect(left).toEqual([]);
    expect(root.textContent).toContain("room.error.talk_server_off");

    root.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await settled();

    expect(own.at(-1)).toEqual({ path: `/bmo/api/talk-links/${TOKEN}/seats`, body: { name: "visitor" } });
  });
});
