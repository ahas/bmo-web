import { beforeAll, expect, mock, test } from "bun:test";
import { computed, ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";

import { clock, settle } from "../../support/clock";
import { globalsRestoredAfter } from "../../support/globals";

import type { ConsoleScreen } from "../../../apps/web/shared/console-bundles";

// The list of screens read again over the one a page holds (docs/web.md, 「Screens a unit brings」): what the console
// could not hear from and what the reader stands on stay, and nothing of another login's does.

mock.module("#console-shared", () => ({ shared: { vue: async () => ({ ref: 1 }) } }));

const { mergedScreens, openScreen, renewScreens, screenOpened, useConsoleScreens, useNewerScreens, useScreenTakenDown, useScreensLacking, useScreensReader } = await import("../../../apps/web/app/domain/console-screens");
const { watchTyping } = await import("../../../apps/web/app/domain/page-held");
const { readWhole, rereading } = await import("../../../apps/web/app/domain/live-screens");

globalsRestoredAfter(["computed", "useState", "useRequestFetch", "useRouter", "useUserSession", "useNuxtApp", "window", "fetch", "document", "HTMLElement"]);

const screen = (name: string, over: Partial<ConsoleScreen> = {}) =>
  ({ name, screenPath: `/${name}`, module: `/${name}.js`, stylesheet: null, words: {}, ...over }) as ConsoleScreen;
const names = (screens: readonly ConsoleScreen[]) => screens.map((one) => one.name);
const nothing = { unanswered: [], off: [], standing: null, loaded: () => false };

test("a late app joins, and one the reading no longer names leaves", () => {
  expect(names(mergedScreens([screen("a"), screen("gone")], [screen("a"), screen("late")], nothing).screens)).toEqual(["a", "late"]);
});

test("an app that did not answer stays where it stood", () => {
  const held = [screen("a"), screen("quiet"), screen("my-own", { personal: { reached: true } }), screen("b")];
  const read = [screen("a"), screen("b")];

  expect(names(mergedScreens(held, read, { ...nothing, unanswered: ["quiet", "my-"] }).screens)).toEqual(["a", "quiet", "my-own", "b"]);
  expect(names(mergedScreens(held, read, { ...nothing, unanswered: ["*"] }).screens)).toEqual(["a", "quiet", "my-own", "b"]);
});

test("the screen the reader stands on stays and is marked as staying for that alone", () => {
  const stood = mergedScreens([screen("a"), screen("open")], [screen("a")], { ...nothing, standing: "open" });

  expect([names(stood.screens), stood.lingering]).toEqual([["a", "open"], "open"]);
  expect(mergedScreens([screen("open")], [], { ...nothing, standing: "open", unanswered: ["*"] }).lingering).toBeNull();
});

test("a loaded app keeps the files it was loaded from and is named newer, and one not loaded takes the new ones", () => {
  const held = [screen("loaded"), screen("restyled"), screen("same"), screen("unopened")];
  const read = [
    screen("loaded", { module: "/new-1.js", stylesheet: "/new.css" }),
    screen("restyled", { stylesheet: "/restyled.css" }),
    screen("same"),
    screen("unopened", { module: "/new-2.js" })
  ];
  const { screens, newer } = mergedScreens(held, read, { ...nothing, loaded: (one) => one.name !== "unopened" });

  expect(screens.map((one) => [one.module, one.stylesheet])).toEqual([["/loaded.js", null], ["/restyled.js", null], ["/same.js", null], ["/new-2.js", null]]);
  expect(newer).toEqual({ loaded: read[0]!, restyled: read[1]! });
});

// The reader over stand-ins for the app's state and its one request, each request answered when the test says.
const state = new Map<string, { value: unknown }>();
const user = ref({ id: 1 });
const asked: ((screens: ConsoleScreen[]) => void)[] = [];
// The server could not hear from every unit, so an app missing from a reading stays for the same login.
let header: string | null = "*";
let offHeader: string | null = null;

beforeAll(() => {
  const globals = globalThis as Record<string, unknown>;

  globals.computed = computed;
  globals.useState = (key: string, first: () => unknown) => {
    if (!state.has(key)) state.set(key, { value: first() });

    return state.get(key);
  };
  globals.useRequestFetch = () => (_: string, options: { onResponse: (got: { response: Response }) => void }) =>
    new Promise<ConsoleScreen[]>((resolve) =>
      asked.push((screens) => {
        options.onResponse({ response: new Response(null, { headers: { ...(header === null ? {} : { "Screens-Unanswered": header }), ...(offHeader === null ? {} : { "Screens-Off": offHeader }) } }) });
        resolve(screens);
      })
    );
  globals.useRouter = () => ({ currentRoute: { value: { path: "/" } } });
  globals.useUserSession = () => ({ loggedIn: { value: true }, user });
  globals.useNuxtApp = () => ({ $i18n: { mergeLocaleMessage: () => undefined }, hooks: { hookOnce: () => undefined } });
});

test("after the login changes, no screen of the login before stays", async () => {
  const read = useScreensReader();
  const first = read("/");

  asked.shift()!([screen("theirs")]);
  await first;
  user.value = { id: 2 };

  const second = read("/");

  asked.shift()!([screen("mine")]);
  expect(names((await second)!)).toEqual(["mine"]);
});

test("a read answering while a later one is still out stands as its own answer", async () => {
  const read = useScreensReader();
  const earlier = read("/");
  const later = read("/");

  asked[0]!([screen("earlier")]);
  expect(names((await earlier)!)).toContain("earlier");

  asked[1]!([screen("later")]);
  expect(names((await later)!)).toContain("later");
  asked.length = 0;
});

test("a read answering after a later one is dropped", async () => {
  const read = useScreensReader();
  const earlier = read("/");
  const later = read("/");

  asked[1]!([screen("newest")]);
  await later;
  asked[0]!([screen("stale")]);
  expect(names((await earlier)!)).not.toContain("stale");
  asked.length = 0;
});

// The reader followed as a shell follows it, each request answered under the next header, the last one standing.
async function followed(...headers: (string | null)[]) {
  const read = useScreensReader();
  const lacking = useScreensLacking();
  const timer = clock();
  const listed: string[][] = [];
  let reads = 0;
  const reading = rereading(() => readWhole(() => read("/"), lacking, async (screens) => void listed.push(names(screens))), timer.later);
  const drain = async () => {
    for (let turn = 0; turn < 20; turn += 1) {
      await settle();

      if (asked.length > 0) {
        header = headers[Math.min(reads, headers.length - 1)]!;
        reads += 1;
        asked.shift()!([screen("a")]);
        await settle();
      }

      timer.fire();
    }
  };

  reading.word();
  await drain();

  return { reading, drain, timer, listed, reads: () => reads };
}

test("an answer naming a screen or the reader's own is read again until the header is gone", async () => {
  for (const said of ["quiet", "my-", "*,quiet"]) {
    const { reads, timer, listed } = await followed(said, null);

    expect([said, reads(), timer.waiting.size]).toEqual([said, 2, 0]);
    expect(listed[0]).toContain("a");
  }
});

test("a screen still unanswered is read five more times, and a new word counts afresh", async () => {
  const { reading, drain, reads } = await followed("quiet");

  expect(reads()).toBe(6);
  reading.word();
  await drain();
  expect(reads()).toBe(12);
});

test("an answer lacking only units yet to answer is not read again", async () => {
  expect((await followed("*")).reads()).toBe(1);
});

test("an app switched off leaves though a unit is unheard and the reader stands on it, its routes with it, and opens again once on", async () => {
  const globals = globalThis as Record<string, unknown>;
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/", component: {} }] });
  const gates: (() => void)[] = [];

  globals.useRouter = () => router;
  globals.window = { location: { href: "http://console.invalid/" } };
  globals.fetch = async (address: string) => {
    if (address.includes("slow")) await new Promise<void>((resolve) => gates.push(resolve));

    const name = new URL(address).pathname.slice(1).replace(".js", "");

    return new Response(`export default{routes:[{path:"/${name}/page",name:"${name}-page",component:{}}]}`, { headers: { "content-type": "text/javascript" } });
  };

  const read = useScreensReader();
  const answered = async (screens: ConsoleScreen[], off: string | null) => {
    offHeader = off;
    header = "*";

    const listed = read("/");

    asked.shift()!(screens);

    return names((await listed)!);
  };
  const reread = async () => null;

  asked.length = 0;
  await answered([screen("open"), screen("slow")], null);
  await openScreen(router, screen("open"), reread);
  await router.push("/open/page");

  const late = openScreen(router, screen("slow"), reread);

  expect(await answered([], "open,slow")).not.toContain("open");
  expect([router.hasRoute("open-page"), screenOpened(screen("open")), useScreenTakenDown().value]).toEqual([false, false, "open"]);

  while (gates.length === 0) await settle();

  gates.shift()!();
  await late;
  expect([router.hasRoute("slow-page"), screenOpened(screen("slow"))]).toEqual([false, false]);

  expect(await answered([screen("open")], null)).toContain("open");
  await openScreen(router, screen("open"), reread);
  expect([router.hasRoute("open-page"), screenOpened(screen("open"))]).toEqual([true, true]);
});

// A loaded screen opened at its first release and then named at its second, whose files answer as `status` says.
async function released(name: string, status = 200, over: Partial<ConsoleScreen> = {}, answering: Promise<void> = Promise.resolve()) {
  const globals = globalThis as Record<string, unknown>;
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: "/", component: {} }, { path: "/elsewhere", component: {} }] });

  globals.document = { querySelector: () => null };
  globals.window = { location: { href: "http://console.invalid/" } };
  globals.fetch = async (address: string) => {
    const release = new URL(address).pathname.slice(1).replace(".js", "");
    const pages = ["one", "two"].map((page) => `{path:"/${name}/${page}",name:"${release}-${page}",meta:{key:"${name}"},component:{}}`);

    if (release.endsWith("-2")) await answering;

    return new Response(`export default{routes:[${pages}]}`, { status: release.endsWith("-2") ? status : 200 });
  };

  const old = screen(name, { module: `/${name}-1.js`, ...over });
  const next = screen(name, { module: `/${name}-2.js`, ...over });

  await openScreen(router, old, async () => null);
  useConsoleScreens().value = [old];
  useNewerScreens().value = { [name]: next };

  const move = (to: string, from: string) => renewScreens(router, router.resolve(to), router.resolve(from));
  const listed = () => useConsoleScreens().value[0]!.module;

  return { router, old, next, move, listed };
}

test("a move to another path stands the newer screen's routes, and a change of the query alone does not", async () => {
  const { router, next, move, listed } = await released("unit-a");

  await move("/unit-a/one?tab=2", "/unit-a/one");
  expect(listed()).toBe("/unit-a-1.js");

  await move("/unit-a/two", "/unit-a/one");
  expect([listed(), router.hasRoute("unit-a-1-one"), useNewerScreens().value]).toEqual([next.module, false, {}]);

  await openScreen(router, next, async () => null);
  expect(router.hasRoute("unit-a-2-two")).toBe(true);
});

test("a staying screen with typed words keeps the old one", async () => {
  class Field {
    isConnected = true;
    isContentEditable = false;
    type = "text";
    value = "words";
    matches = () => true;
  }
  const field = new Field();
  let input: (event: unknown) => void = () => undefined;

  (globalThis as Record<string, unknown>).HTMLElement = Field;
  watchTyping({ addEventListener: (_: string, listener: unknown) => void (input = listener as typeof input) });
  input({ composedPath: () => [field] });

  const { router, old, move, listed } = await released("unit-b");

  await move("/unit-b/two", "/unit-b/one");
  field.isConnected = false;
  expect([listed(), router.hasRoute("unit-b-1-one")]).toEqual([old.module, true]);
});

test("a newer screen whose files do not load keeps the old one", async () => {
  const { router, old, move, listed } = await released("unit-c", 404);

  await move("/unit-c/two", "/unit-c/one");
  expect([listed(), router.hasRoute("unit-c-1-one")]).toEqual([old.module, true]);
});

test("a screen left behind is renewed at the move, but one with a panel in the frame stays", async () => {
  const plain = await released("unit-d");

  await plain.move("/elsewhere", "/unit-d/one");
  expect([plain.listed(), plain.router.hasRoute("unit-d-1-one")]).toEqual([plain.next.module, false]);

  const framed = await released("unit-e", 200, { panels: [{ service: "unit-e", place: "frame", name: "player", title: "title", icon: "icon" }] });

  await framed.move("/elsewhere", "/unit-e/one");
  expect([framed.listed(), framed.router.hasRoute("unit-e-1-one")]).toEqual([framed.old.module, true]);
});

test("a move overtaken while the newer files load renews nothing", async () => {
  const gate = Promise.withResolvers<void>();
  const { router, old, move, listed } = await released("unit-f", 200, {}, gate.promise);
  const overtaken = move("/unit-f/two", "/unit-f/one");

  await router.push("/elsewhere");
  gate.resolve();
  await overtaken;
  expect([listed(), router.hasRoute("unit-f-1-one")]).toEqual([old.module, true]);
});
