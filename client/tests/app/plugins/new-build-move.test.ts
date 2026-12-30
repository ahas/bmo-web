import { beforeAll, beforeEach, expect, test } from "bun:test";
import { ref } from "vue";

import { globalsRestoredAfter } from "../../support/globals";

import type { Ref } from "vue";

// A window on an older build loads again as it moves, though never while it carries a live talk (docs/web.md,
// 「Running as a service」).

const hooks = new Map<string, (payload?: unknown) => void>();
const moves: ((to: { fullPath: string }) => void)[] = [];
let failed: (error: unknown, to: { fullPath: string }) => void;
const loaded: string[] = [];
const states = new Map<string, Ref<unknown>>();
const desk = { talking: false };

globalsRestoredAfter(["defineNuxtPlugin", "reloadNuxtApp", "useRouter", "useRuntimeConfig", "useState", "window"]);

beforeAll(async () => {
  Object.assign(globalThis, {
    window: { bmoTalkDesk: desk },
    reloadNuxtApp: ({ path }: { path: string }) => loaded.push(path),
    useRouter: () => ({
      beforeEach: () => {},
      beforeResolve: (move: (to: { fullPath: string }) => void) => moves.push(move),
      onError: (handler: typeof failed) => (failed = handler)
    }),
    useRuntimeConfig: () => ({ app: { baseURL: "/base/" } }),
    useState: (key: string, initial?: () => unknown) => {
      const state = states.get(key) ?? ref(initial?.());

      states.set(key, state);

      return state;
    },
    // The plugin is set up as it is loaded.
    defineNuxtPlugin: (setup: (nuxtApp: unknown) => void) => setup({ $i18n: { t: (key: string) => key }, hook: (name: string, run: () => void) => hooks.set(name, run) })
  });

  await import("../../../apps/web/app/plugins/new-build-move.client");
});

beforeEach(() => {
  loaded.length = 0;
});

test("a new build and a page that does not load leave a talking window standing, and load it once the talk is over", () => {
  const error = new Error("chunk");
  const to = { fullPath: "/rooms/2" };

  hooks.get("app:manifest:update")!();
  hooks.get("app:chunkError")!({ error });

  desk.talking = true;
  moves[0]!(to);
  failed(error, to);
  expect(loaded).toEqual([]);

  desk.talking = false;
  moves[0]!(to);
  failed(error, to);
  expect(loaded).toEqual(["/base/rooms/2", "/base/rooms/2"]);
});
