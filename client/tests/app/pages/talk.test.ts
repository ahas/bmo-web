import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from "vue";

import { globalsRestoredAfter } from "../../support/globals";
import "../../support/render-page";
import { createApp } from "../document-app";

import type { TalkSeating } from "../../../apps/web/app/domain/talk-desk";
import type { Component, Ref } from "vue";

// The two pages a talk is reached by from outside its room (docs/web.md, 「The talk of several」): neither sends a
// person or a request to another server before a press. Each is mounted with the card and its talk desk, the library's
// controls and the network stood in for.

const TOKEN = "5a".repeat(32);
const LINK = `https://talk.example.test/bmo/talk/${TOKEN}`;

const own: { path: string; body: unknown }[] = [];
const abroad: string[] = [];
// Where the page went, and each end of a standing talk, in order.
const left: string[] = [];
const joined: TalkSeating[] = [];
const kept = new Map<string, Ref<unknown>>();
let mine: (seating: TalkSeating) => boolean;
let connection = "on";
let elsewhere: (address: string, init: RequestInit) => Response = () => new Response("");
// What this console answers about its own link, and the addresses asked for it.
let lookup: () => Response;
const looked: string[] = [];
// Ends the talk or the join of the page last mounted.
let stop: () => void;
const apps: { unmount: () => void }[] = [];
let query: Record<string, string> = {};
let params: Record<string, string> = {};
let meta: Record<string, unknown> = {};

const realFetch = globalThis.fetch;

globalsRestoredAfter(["computed", "ref", "shallowRef", "reactive", "watch", "onMounted", "onBeforeUnmount", "useI18n", "useState", "useRoute", "useUserSession", "useRuntimeConfig", "useRequestFetch", "navigateTo", "definePageMeta", "$fetch"]);

async function $fetch(path: string, options?: { body?: unknown }): Promise<unknown> {
  own.push({ path, body: options?.body });
  if (path.endsWith("/api/talk-ready")) return { connection };
  if (path === "/api/me/sections") return [{ section: "rooms", read: true, write: true }];

  throw new Error(`unexpected request: ${path}`);
}

Object.assign(globalThis, {
  computed,
  ref,
  shallowRef,
  reactive,
  watch,
  onMounted,
  onBeforeUnmount,
  $fetch,
  useI18n: () => ({ t: (key: string) => key }),
  useState: <T>(key: string, made: () => T) => kept.get(key) ?? kept.set(key, ref(made())).get(key),
  useRoute: () => ({ query, params }),
  useUserSession: () => ({ user: ref({ id: 2, name: "tester" }) }),
  useRuntimeConfig: () => ({ app: { baseURL: "/bmo/" } }),
  useRequestFetch: () => $fetch,
  navigateTo: async () => {},
  definePageMeta: (given: Record<string, unknown>) => (meta = given)
});

const passed = (tag: string) => defineComponent({ setup: (_, { slots }) => () => h(tag, slots.default?.()) });
const STANDINS: Record<string, Component> = {
  LinkedTalk: defineComponent({
    props: { mine: { type: Function, required: true } },
    emits: ["started", "stopped"],
    setup(props, { slots, emit }) {
      mine = props.mine as typeof mine;
      stop = () => emit("stopped");

      const join = (seating: TalkSeating) => {
        // The desk copies what it is handed, as it must for a framed page.
        joined.push(structuredClone(seating));
        emit("started");
      };

      return () => h("div", slots.default?.({ state: { stage: "off" }, join, end: () => left.push("end") }));
    }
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
  UIcon: passed("i"),
  UCollapsible: defineComponent({ setup: (_, { slots }) => () => h("div", [slots.default?.(), slots.content?.()]) }),
  UAlert: defineComponent({ props: { description: String }, setup: (props) => () => h("p", props.description) })
};

const page = async (name: string): Promise<Component> => ((await import(new URL(`../../../apps/web/app/pages/${name}.vue`, import.meta.url).pathname)) as { default: Component }).default;
const outcome = ((await import(new URL("../../../apps/web/app/components/TalkServerOutcome.vue", import.meta.url).pathname)) as { default: Component }).default;
const notice = ((await import(new URL("../../../apps/web/app/components/TalkCheckNotice.vue", import.meta.url).pathname)) as { default: Component }).default;

beforeAll(() => {
  GlobalRegistrator.register({ url: `https://console.example.test/bmo/talk/${TOKEN}` });
  Object.defineProperty(window.location, "assign", { configurable: true, value: (to: string) => left.push(to) });
  globalThis.fetch = (async (address: string, init: RequestInit) => {
    if (address.startsWith("/bmo/api/talk-links/")) {
      looked.push(address);

      return lookup();
    }

    abroad.push(address);

    return elsewhere(address, init);
  }) as typeof fetch;
});
afterAll(async () => {
  globalThis.fetch = realFetch;
  await GlobalRegistrator.unregister();
});
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
});
beforeEach(() => {
  looked.length = 0;
  lookup = () => Response.json({ signedIn: false });
  elsewhere = () => new Response("");
  own.length = 0;
  abroad.length = 0;
  left.length = 0;
  joined.length = 0;
  kept.clear();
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
  for (const [standin, component] of Object.entries({ ...STANDINS, TalkServerOutcome: outcome, TalkCheckNotice: notice })) app.component(standin, component);
  document.body.replaceChildren(root);
  app.mount(root);
  apps.push(app);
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

  test("asks the link's server nothing, and joins by the link, whose talk it then knows as its own", async () => {
    query = { text: `Join us: ${LINK}` };
    const root = await mounted("talk/move");

    await press(button(root, "talk_join"));

    expect(abroad).toEqual([]);
    expect(joined).toEqual([{ how: "move-link", link: { link: LINK, base: "https://talk.example.test/bmo/", token: TOKEN, host: "talk.example.test" } }]);
    expect(mine(joined[0]!)).toBe(true);
    expect(mine({ how: "link", token: TOKEN, name: "visitor" })).toBe(false);
  });

  test("sends a code another page gave once, whether or not the person left in between", async () => {
    query = { code: "code-a" };
    const root = await mounted("talk/move");

    await press(button(root, "talk_join"));
    expect(mine(joined[0]!)).toBe(true);
    const back = await mounted("talk/move");

    expect(button(back, "talk_join").hasAttribute("disabled")).toBe(true);
    expect(joined).toEqual([{ how: "move", code: "code-a" }]);
  });

  test("holds the join where this server's connection is off, and keeps the way in as a visitor", async () => {
    query = { link: LINK };
    connection = "off";
    const root = await mounted("talk/move");

    expect(button(root, "talk_join").hasAttribute("disabled")).toBe(true);
    expect(button(root, "talk_guest").getAttribute("to")).toBe(LINK);
    expect(root.textContent).toContain("room.error.talk_server_off");
  });

  test("asks how the link stands once a press has ended, and takes the joining away from a closed one", async () => {
    query = { link: LINK };
    elsewhere = () => Response.json({ signedIn: false });
    const root = await mounted("talk/move");

    await press(button(root, "talk_join"));
    expect(abroad).toEqual([]);
    stop();
    await settled();

    expect(abroad).toEqual([`https://talk.example.test/bmo/api/talk-links/${TOKEN}`]);
    expect(button(root, "talk_join").hasAttribute("disabled")).toBe(false);

    elsewhere = () => Response.json({ data: { code: "no-link" } }, { status: 404 });
    stop();
    await settled();

    expect(root.textContent).toContain("room.message.talk_link_gone");
    expect(button(root, "talk_join")).toBeUndefined();
    expect(button(root, "talk_guest")).toBeUndefined();
  });

  test("holds the join while the link cannot be checked, and allows it again once the link answers", async () => {
    query = { link: LINK };
    elsewhere = () => new Response("", { status: 503 });
    const root = await mounted("talk/move");

    await press(button(root, "talk_join"));
    stop();
    await settled();

    expect(root.textContent).toContain("room.message.talk_link_unchecked");
    expect(button(root, "talk_join").hasAttribute("disabled")).toBe(true);
    expect(button(root, "talk_guest")).toBeDefined();

    elsewhere = () => Response.json({ signedIn: false });
    await press(button(root, "talk_check_again"));

    expect(button(root, "talk_join").hasAttribute("disabled")).toBe(false);
  });

  test("recovers by itself where this server was down", async () => {
    query = { link: LINK };
    connection = "down";
    const root = await mounted("talk/move");

    expect(root.textContent).toContain("room.error.talk_server_down");

    connection = "on";
    window.dispatchEvent(new Event("online"));
    await settled();

    expect(button(root, "talk_join").hasAttribute("disabled")).toBe(false);
  });
});

describe("the link page", () => {
  test("calls no link closed that it could not check, and takes the guest in once it answers", async () => {
    params = { token: TOKEN };
    query = {};
    lookup = () => new Response("", { status: 503 });
    const root = await mounted("talk/[token]");

    expect(root.textContent).toContain("room.message.talk_link_unchecked");
    expect(root.textContent).not.toContain("room.message.talk_link_gone");
    expect(root.querySelector("form")).toBeNull();

    lookup = () => Response.json({ signedIn: false });
    window.dispatchEvent(new Event("online"));
    await settled();

    expect(root.querySelector("form")).not.toBeNull();
  });

  test("says a closed link is closed, and asks nothing for an address that names none", async () => {
    params = { token: TOKEN };
    query = {};
    lookup = () => Response.json({ data: { code: "no-link" } }, { status: 404 });

    expect((await mounted("talk/[token]")).textContent).toContain("room.message.talk_link_gone");

    looked.length = 0;
    params = { token: "not-a-token" };

    expect((await mounted("talk/[token]")).textContent).toContain("room.message.talk_link_gone");
    expect(looked).toEqual([]);
  });

  test("asks about the link again as a join ends", async () => {
    params = { token: TOKEN };
    query = {};
    const root = await mounted("talk/[token]");

    lookup = () => Response.json({ data: { code: "no-talk" } }, { status: 404 });
    stop();
    await settled();

    expect(looked.length).toBe(2);
    expect(root.textContent).toContain("room.error.talk_over");
  });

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

  test("ends a talk standing here, then goes to a server that can join, keeping no address unasked", async () => {
    elsewhere = () => Response.json({ connection: "on" });
    await typed("own.example.test/bmo");

    expect(left).toEqual(["end", `https://own.example.test/bmo/talk/move?link=${encodeURIComponent(`https://console.example.test/bmo/talk/${TOKEN}`)}`]);
    expect(window.localStorage.length).toBe(0);
  });

  test("stays where the server cannot, says why, and still takes the visitor in", async () => {
    elsewhere = () => Response.json({ connection: "off" });
    const root = await typed("own.example.test/bmo");

    expect(left).toEqual([]);
    expect(root.textContent).toContain("room.error.talk_server_off");

    root.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await settled();

    expect(joined).toEqual([{ how: "link", token: TOKEN, name: "visitor" }]);
    expect(mine(joined[0]!)).toBe(true);
  });
});
