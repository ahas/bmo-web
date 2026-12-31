import { onMounted, shallowRef, watch } from "vue";
import { START_LOCATION } from "vue-router";

import { SECRET_QUERY, withoutRequest } from "#shared/secret-kinds";

import type { LocationQuery, RouteLocationNormalized, RouteLocationRaw, Router } from "vue-router";

// A window an address opens (docs/web.md, 「A window an address opens」): the keys that ask for it are taken off the
// address and handed to the window, so what is open over a screen is no place in the history.

export type WindowKind = "todo" | "settings" | "secret" | "question" | "info";

export interface WindowAsk {
  // The screen the ask stands over.
  path: string;
  // The keys that ask for this window, and the query the address stands at without any window's keys.
  query: LocationQuery;
  rest: LocationQuery;
  // Whether the navigation that asked was cancelled, so the reader is still on the screen they asked from.
  cancelled: boolean;
}

type Asks = Partial<Record<WindowKind, WindowAsk>>;

interface Split {
  asks: [WindowKind, LocationQuery][];
  rest: LocationQuery;
}

const ROOM_SCREENS = "/rooms/";

function only(query: LocationQuery, keys: readonly string[]): LocationQuery {
  return Object.fromEntries(Object.entries(query).filter(([key]) => keys.includes(key)));
}

// The windows an address asks for and the query left without them; null where it asks for none.
function split(path: string, query: LocationQuery): Split | null {
  const asks: Split["asks"] = [];
  let rest = query;

  if (SECRET_QUERY in query) {
    rest = withoutRequest(query) as LocationQuery;
    asks.push(["secret", only(query, Object.keys(query).filter((key) => !(key in rest)))]);
  }

  const named: WindowKind[] = path.startsWith(ROOM_SCREENS) ? ["todo", "settings", "question", "info"] : ["todo", "settings"];

  for (const kind of named) {
    if (!(kind in query)) continue;

    asks.push([kind, only(query, [kind])]);
    rest = Object.fromEntries(Object.entries(rest).filter(([key]) => key !== kind));
  }

  return asks.length === 0 ? null : { asks, rest };
}

function sameQuery(one: LocationQuery, other: LocationQuery): boolean {
  const keys = Object.keys(one);

  return keys.length === Object.keys(other).length && keys.every((key) => String(one[key]) === String(other[key]));
}

// Whether a navigation goes nowhere but to ask for a window over the screen standing.
function asksOverScreen(to: RouteLocationNormalized, from: RouteLocationNormalized, rest: LocationQuery): boolean {
  const before = split(from.path, from.query)?.rest ?? from.query;

  return to.path === from.path && sameQuery(rest, before) && (to.hash === "" || to.hash === from.hash);
}

export function createWindowAsks(router: Router) {
  const held = shallowRef<Asks>({});
  // Asks of a navigation on its way to another screen, handed over once it has arrived.
  let owed: (Split & { path: string }) | null = null;
  // Where the last step through the history landed, until that navigation is judged.
  let stepped: string | null = null;

  router.options.history.listen((to, _from, information) => {
    stepped = information.type === "pop" ? to : null;
  });

  function hand(asks: [WindowKind, LocationQuery][], rest: LocationQuery, path: string, cancelled: boolean): void {
    const added = Object.fromEntries(asks.map(([kind, query]) => [kind, { path, query, rest, cancelled }]));

    held.value = { ...held.value, ...added };
  }

  router.afterEach((to, _from, failure) => {
    stepped = null;

    if (failure !== undefined) return;

    // An ask not yet taken is let go of as the reader leaves its screen.
    held.value = Object.fromEntries(Object.entries(held.value).filter(([, ask]) => ask.path === to.path));

    // A navigation that took this one's place arrives elsewhere, and the ask goes with the one it replaced.
    if (owed !== null && owed.path === to.path) hand(owed.asks, owed.rest, to.path, false);
    owed = null;
  });

  return {
    held,

    /** What a navigation is answered with: nothing where it goes on as it is. */
    guard(to: RouteLocationNormalized, from: RouteLocationNormalized): false | RouteLocationRaw | undefined {
      const popped = stepped !== null && router.resolve(stepped).fullPath === to.fullPath;

      stepped = null;

      // A first load's address, and its arriving again, are answered by `openFromAddress` once the app stands.
      if (from === START_LOCATION || to.fullPath === from.fullPath) return;

      const asked = split(to.path, to.query);

      if (asked === null) return;

      const bare = { path: to.path, query: asked.rest, hash: to.hash };

      // A step back or forward onto an address naming a window asks for none.
      if (popped) return { ...bare, replace: true };

      if (asksOverScreen(to, from, asked.rest)) {
        hand(asked.asks, asked.rest, to.path, true);

        return false;
      }

      owed = { ...asked, path: to.path };

      return bare;
    },

    /** Opens what the address a page was loaded at asks for. The keys come off first, so the window's own entry
     * never stands above an address that names it. */
    async openFromAddress(): Promise<void> {
      await router.isReady();

      const { path, query, hash } = router.currentRoute.value;
      const asked = split(path, query);

      if (asked === null) return;

      await router.replace({ path, query: asked.rest, hash });

      if (router.currentRoute.value.path === path) hand(asked.asks, asked.rest, path, false);
    },

    /** The ask for a window, handed out once. */
    take(kind: WindowKind, takes: (ask: WindowAsk) => boolean = () => true): WindowAsk | null {
      const ask = held.value[kind];

      if (ask === undefined || !takes(ask)) return null;

      const left = { ...held.value };

      delete left[kind];
      held.value = left;

      return ask;
    }
  };
}

const made = new WeakMap<Router, ReturnType<typeof createWindowAsks>>();

export function windowAsks(router: Router): ReturnType<typeof createWindowAsks> {
  const standing = made.get(router) ?? createWindowAsks(router);

  made.set(router, standing);

  return standing;
}

/** Answers each ask for a window of this kind while the component calling it stands. */
export function useWindowAsk(kind: WindowKind, answer: (ask: WindowAsk) => void, takes?: (ask: WindowAsk) => boolean): void {
  const asks = windowAsks(useRouter());

  onMounted(() => {
    watch(
      () => asks.held.value[kind],
      () => {
        const ask = asks.take(kind, takes);

        if (ask !== null) answer(ask);
      },
      { immediate: true }
    );
  });
}
