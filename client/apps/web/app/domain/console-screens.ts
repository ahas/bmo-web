import { shallowReactive } from "vue";

import { liveTalkingState } from "./briefing";
import { BUNDLE_AREA, BundleUnanswered, bundleLoaded, loadBundle, unlinkStylesheet } from "./bundle-loader";
import { screenWords } from "./own-screen-names";
import { pageHeld, pageHolds, screenStays } from "./page-held";
import { sameKept } from "./same-kept";
import { unavailableRoute } from "./screen-unavailable";
import { useSettings } from "./settings-dialog";
import { useSignedLogin } from "./signed-login";

import { ANY_UNANSWERED, OFF_HEADER, OWN_UNANSWERED, UNANSWERED_HEADER } from "#shared/console-bundles";

import type { MovedRoute } from "./page-held";
import type { ConsoleScreen } from "#shared/console-bundles";
import type { RouteLocationNormalizedLoaded, Router } from "vue-router";

// The screens units bring that the reader may open (docs/web.md, 「Screens a unit brings」): read from the console's
// own list with the page and again as the list moves, their words merged into the pack, and each bundle's module loaded the first time its
// screen path is opened, its routes then standing under the console's frame in place of a console page at the
// same address. A screen that does not load has the list read again, and is loaded once more where the list now
// names it at other files.

/** The screens the reader may open, as the page read them. */
export function useConsoleScreens() {
  return useState<ConsoleScreen[]>("console-screens", () => []);
}

/** The loaded screens the list last read names at other files, each as it was read, by name. */
export function useNewerScreens() {
  return useState<Record<string, ConsoleScreen>>("console-screens-newer", () => ({}));
}

/** The screens whose panels this tab has drawn, by name, since each was last renewed. */
export function usePanelScreens() {
  return useState<string[]>("console-panel-screens", () => []);
}

/** Notes a screen as one a panel was drawn of. */
export function usePanelNote(): (name: string) => void {
  const drawn = usePanelScreens();

  return (name) => {
    if (!drawn.value.includes(name)) drawn.value = [...drawn.value, name];
  };
}

/** The screen kept in the list for no other reason than that the reader stands on it, by name. */
export function useLingeringScreen() {
  return useState<string | null>("console-screens-lingering", () => null);
}

/** Whether the list last merged may lack a screen that no word of the console's will bring: one its answer named
 * itself, or the reader's own. */
export function useScreensLacking() {
  return useState<boolean>("console-screens-lacking", () => false);
}

/** The screen the tab stood on as its app was switched off for the whole deployment, by name, until the shell has
 * led the tab away. */
export function useScreenTakenDown() {
  return useState<string | null>("console-screens-taken-down", () => null);
}

/** What a list read again is merged by: what the answer says it may lack, the screens it says are switched off, the
 * name of the screen the reader stands on, and which screens' bundles the tab has loaded. */
export interface ScreensMerge {
  unanswered: readonly string[];
  off: readonly string[];
  standing: string | null;
  loaded: (screen: ConsoleScreen) => boolean;
}

/**
 * The list read again merged over the list held for the same login. A screen whose bundle is loaded keeps the files
 * it was loaded from, since another address would open it anew, and `newer` holds it as read where the reading names
 * other files. A screen the reading does not name stays, where it stood, while the reading may lack it for want of an answer or the reader stands on it; `lingering` names the one
 * that stays for the latter alone. A screen switched off never stays.
 */
export function mergedScreens(held: readonly ConsoleScreen[], read: readonly ConsoleScreen[], { unanswered, off, standing, loaded }: ScreensMerge): { screens: ConsoleScreen[]; lingering: string | null; newer: Record<string, ConsoleScreen> } {
  const before = new Map(held.map((screen) => [screen.name, screen]));
  const newer: Record<string, ConsoleScreen> = {};
  const screens = read.map((screen) => {
    const had = before.get(screen.name);

    if (had === undefined || !loaded(had)) return screen;

    if (had.module !== screen.module || had.stylesheet !== screen.stylesheet) newer[screen.name] = screen;

    return { ...screen, module: had.module, stylesheet: had.stylesheet };
  });
  let lingering: string | null = null;
  // Where the next screen kept goes: after the last held screen that stands in the merged list.
  let at = 0;

  for (const screen of held) {
    const found = screens.findIndex((one) => one.name === screen.name);

    if (found >= 0) {
      at = found + 1;
      continue;
    }

    if (off.includes(screen.name)) continue;

    const owed = unanswered.includes(ANY_UNANSWERED) || unanswered.includes(screen.name) || (screen.personal !== undefined && unanswered.includes(OWN_UNANSWERED));

    if (!owed && screen.name !== standing) continue;

    if (!owed) lingering = screen.name;

    screens.splice(at, 0, screen);
    at += 1;
  }

  return { screens, lingering, newer };
}

/** Reads the list of screens the reader may open, at the address a page stands at. */
export type ScreensReader = (path: string) => Promise<ConsoleScreen[] | null>;

/** What reads the list again: what it reads is merged over the list the same login read, or replaces another
 * login's, and its words are merged into the pack; a list that cannot be read leaves the page's as it was and reads
 * as null. With no session the list is asked for the address the page stands at, since only a share page's own bundle
 * is answered then, and only there. An answer is dropped, and reads as the list standing then, where a read asked
 * later has already answered or the login it was asked for has changed (docs/web.md, 「Access」). */
export function useScreensReader(): ScreensReader {
  const screens = useConsoleScreens();
  const lingering = useLingeringScreen();
  const lacking = useScreensLacking();
  const newer = useNewerScreens();
  const takenDown = useScreenTakenDown();
  const asked = useState<number>("console-screens-asked", () => 0);
  const answered = useState<number>("console-screens-answered", () => 0);
  const listedFor = useState<string | null>("console-screens-login", () => null);
  const fetching = useRequestFetch();
  const router = useRouter();
  const login = useSignedLogin();
  const { loggedIn } = useUserSession();
  const i18n = useNuxtApp().$i18n as { mergeLocaleMessage: (locale: string, words: Record<string, unknown>) => void };

  return async (path) => {
    const query = loggedIn.value ? {} : { path };
    const ask = ++asked.value;
    const askedFor = login.value;
    let unanswered: string[] = [];
    let off: string[] = [];
    const read = await fetching<ConsoleScreen[]>("/api/console-bundles", {
      query,
      onResponse: ({ response }) => {
        unanswered = response.headers.get(UNANSWERED_HEADER)?.split(",") ?? [];
        off = response.headers.get(OFF_HEADER)?.split(",") ?? [];
      }
    }).catch(() => null);

    if (ask < answered.value || askedFor !== login.value) return screens.value;

    if (read === null) return null;

    const held = listedFor.value === askedFor ? screens.value : [];
    const standing = screenAt(held, router.currentRoute.value.path)?.name ?? null;
    const merged = mergedScreens(held, read, { unanswered, off, standing, loaded: bundleLoaded });
    const next = sameKept(screens.value, merged.screens);

    answered.value = ask;
    listedFor.value = askedFor;
    lingering.value = merged.lingering;
    newer.value = merged.newer;
    lacking.value = unanswered.some((name) => name !== ANY_UNANSWERED);

    if (next !== screens.value) {
      screens.value = next;
      mergeWords((locale, words) => i18n.mergeLocaleMessage(locale, words), next);
    }

    for (const name of off) takeDown(router, name);

    if (standing !== null && off.includes(standing)) takenDown.value = standing;

    return screens.value;
  };
}

/** The attributes the page area carries while the path open is a bundle's screen: the mark that holds the bundle's
 * variant rules to it, and the containment that makes it the box the screen's fixed positions are laid out in, so a
 * screen fixed to the window fills the page area alone (docs/web.md, 「Screens a unit brings」). */
export function useBundleArea() {
  const route = useRoute();
  const screens = useConsoleScreens();

  return computed(() => (screenAt(screens.value, route.path) === null ? {} : { [BUNDLE_AREA]: "", style: { contain: "layout" } }));
}

/** The bar the console draws over a bundle's screen: the manifest's title and icon, where the route the screen
 * stands at asks for the console's bar in its meta (docs/web.md, 「The title bar」); none where it draws its own. The
 * bar follows the route being gone to from the moment the router takes the navigation, so it stands before that
 * screen mounts, and it stays while the screen being left still stands. */
export function useBundleBar() {
  const shown = useRoute();
  const going = useRouter().currentRoute;
  const screens = useConsoleScreens();
  const barOf = (route: RouteLocationNormalizedLoaded) => {
    const screen = screenAt(screens.value, route.path);

    return screen === null || route.meta.consoleTitleBar !== true ? null : { title: screen.title, icon: screen.icon };
  };

  return computed(() => barOf(going.value) ?? barOf(shown));
}

/** Whether a path stands at or below a screen path. */
export function under(path: string, screenPath: string): boolean {
  return path === screenPath || path.startsWith(`${screenPath}/`);
}

/** The screen a path stands under, the deepest where screen paths nest, or null. */
export function screenAt(screens: readonly ConsoleScreen[], path: string): ConsoleScreen | null {
  let found: ConsoleScreen | null = null;

  for (const screen of screens) {
    if (under(path, screen.screenPath) && (found === null || screen.screenPath.length > found.screenPath.length)) found = screen;
  }

  return found;
}

/** Whether a path is a bundle's share page, the one road that opens with no session. */
export function sharePath(screens: readonly ConsoleScreen[], path: string): boolean {
  return screens.some((screen) => path.startsWith(`${screen.screenPath}/share/`));
}

// Each bundle's loading, by its module's address, so a module is loaded once while its screen stands.
const opening = new Map<string, Promise<void>>();
const opened = new Set<string>();

// What each screen, by name, has loading or standing: its module's address and what takes its routes down again.
const stood = new Map<string, { module: string; remove: (() => void)[] }>();

// The screens whose last load read the bundle and could not open it on this console.
const unfit = shallowReactive(new Set<string>());

/** Whether a screen did not open for not fitting this console, rather than for its service not answering. */
export function screenUnfit(screen: Pick<ConsoleScreen, "name">): boolean {
  return unfit.has(screen.name);
}

/** Whether a screen's routes already stand. */
export function screenOpened(screen: ConsoleScreen): boolean {
  return opened.has(screen.module);
}

/** A reader's own screen whose PC did not answer as the list was read, which is not loaded, since it could read none
 * of its data (docs/web.md, 「A reader's own screens」). */
export function pcOff(screen: ConsoleScreen): boolean {
  return screen.personal?.reached === false;
}

// Loads a screen's bundle and stands its routes, in place of any console page at or below its screen path.
function standScreen(router: Router, screen: ConsoleScreen): Promise<void> {
  if (pcOff(screen)) {
    unfit.delete(screen.name);

    return Promise.reject(new Error(`${screen.name}: its PC is off`));
  }

  let held = opening.get(screen.module);

  if (held === undefined) {
    const load = { module: screen.module, remove: [] as (() => void)[] };

    stood.set(screen.name, load);
    held = loadBundle(screen).then(({ routes }) => {
      // Taken down while it loaded: its routes are not stood.
      if (stood.get(screen.name) !== load) return;

      for (const route of router.getRoutes()) {
        if (route.name !== undefined && under(route.path, screen.screenPath)) router.removeRoute(route.name);
      }

      load.remove = routes.map((route) => router.addRoute(route));

      opened.add(screen.module);
      unfit.delete(screen.name);
    });
    opening.set(screen.module, held);
    held.catch((error: unknown) => {
      if (stood.get(screen.name) !== load) return;

      opening.delete(screen.module);

      if (error instanceof BundleUnanswered) unfit.delete(screen.name);
      else unfit.add(screen.name);

      console.error(`console bundles: ${screen.name} did not load:`, error);
    });
  }

  return held;
}

// Takes a screen's routes out of the router and forgets its loading, so the screen is loaded anew once listed again.
function takeDown(router: Router, name: string): void {
  const unavailable = unavailableRoute({ name });

  if (router.hasRoute(unavailable)) router.removeRoute(unavailable);

  const load = stood.get(name);

  if (load === undefined) return;

  stood.delete(name);
  opening.delete(load.module);
  opened.delete(load.module);
  unfit.delete(name);

  for (const remove of load.remove) remove();
}

/**
 * Loads a screen's bundle and stands its routes, in place of any console page at or below its screen path. Where it
 * does not load, the list is read again with `reread`, and where it now names the screen at another module or
 * stylesheet the screen is loaded once more from those: a unit released since the list was read serves its files
 * under new names, which the console has read by the time the old ones failed (docs/web.md, 「Screens a unit
 * brings」). Rejects where the screen still does not load.
 */
export async function openScreen(router: Router, screen: ConsoleScreen, reread: () => Promise<ConsoleScreen[] | null>): Promise<void> {
  try {
    await standScreen(router, screen);
  } catch (error) {
    const named = (await reread())?.find((one) => one.name === screen.name);

    if (named === undefined || (named.module === screen.module && named.stylesheet === screen.stylesheet && pcOff(named) === pcOff(screen))) throw error;

    await standScreen(router, named);
  }
}

// The modules of newer screens that were read and did not open, which no later move tries again.
const refused = new Set<string>();

function panelAt(screen: ConsoleScreen, place: string): boolean {
  return screen.panels?.some((panel) => panel.place === place) === true;
}

/**
 * Renews the loaded screens the list names at other files, on a move to another path alone (docs/web.md, 「Screens a
 * unit brings」). The screen gone to is loaded from its new files before the old routes go, and stays as it is where
 * they do not load or the page is held. Every other one loses its routes and is loaded when next opened, but one
 * drawing a panel that the move would leave standing.
 */
export async function renewScreens(router: Router, to: MovedRoute, from: MovedRoute): Promise<void> {
  if (to.path === from.path) return;

  // All had before the wait, after which the app's context is gone.
  const screens = useConsoleScreens();
  const newer = useNewerScreens();
  const talking = liveTalkingState();
  const settings = useSettings();
  const drawn = usePanelScreens();
  const nuxtApp = useNuxtApp();
  // The route stood at as the move began, which another move finishing during the wait changes.
  const standing = router.currentRoute.value;
  const superseded = () => router.currentRoute.value !== standing;
  const listed = (name: string) => screens.value.find((screen) => screen.name === name);
  const unlinkUnnamed = (stylesheet: string) => {
    if (!screens.value.some((screen) => screen.stylesheet === stylesheet)) unlinkStylesheet(stylesheet);
  };
  const renew = (old: ConsoleScreen, next: ConsoleScreen) => {
    const { stylesheet } = old;

    takeDown(router, old.name);
    screens.value = screens.value.map((screen) => (screen.name === old.name ? next : screen));
    newer.value = Object.fromEntries(Object.entries(newer.value).filter(([name]) => name !== old.name));
    drawn.value = drawn.value.filter((name) => name !== old.name);

    // The screen left is drawn until the page gone to has finished.
    // A move drawing no new page leaves this waiting, while a later list may name the stylesheet again.
    if (stylesheet !== null && stylesheet !== next.stylesheet) nuxtApp.hooks.hookOnce("page:finish", () => unlinkUnnamed(stylesheet));
  };
  const target = screenAt(screens.value, to.path)?.name;

  const renewTarget = async (name: string) => {
    const old = listed(name);
    const next = newer.value[name];
    const held = () => pageHeld(to, from, pageHolds(talking.value));

    if (old === undefined || next === undefined || refused.has(next.module) || pcOff(next) || panelAt(old, "frame") || held()) return;

    // The new stylesheet, linked as the module loads, goes where the old screen stays.
    const unlinkNext = () => {
      if (next.stylesheet !== null) unlinkUnnamed(next.stylesheet);
    };

    try {
      await loadBundle(next);
    } catch (error) {
      if (!(error instanceof BundleUnanswered)) refused.add(next.module);

      unlinkNext();
      console.error(`console bundles: ${name} was not renewed:`, error);

      return;
    }

    // The list may have been read again, and the person may have typed, while it loaded.
    const still = listed(name);
    const named = newer.value[name];

    if (superseded() || still === undefined || named?.module !== next.module || named.stylesheet !== next.stylesheet || held()) unlinkNext();
    else renew(still, named);
  };

  if (target !== undefined) await renewTarget(target);

  // The reader has gone elsewhere, so what this move would leave is not what stands now.
  if (superseded()) return;

  const stays = screenStays(to, from);

  for (const [name, next] of Object.entries(newer.value)) {
    const old = listed(name);

    if (name === target || old === undefined || refused.has(next.module)) continue;

    // A panel in the frame stands over every screen, and one a staying screen or the open settings draw stands too.
    if (panelAt(old, "frame") || (stays && (old.panels?.length ?? 0) > 0) || (settings.value.open && panelAt(old, "settings-section"))) continue;

    renew(old, next);
  }
}

/** Merges every screen's words into the console's pack, under each bundle's own namespace, a reader's own screen's in
 * every language of the console's (docs/web.md, 「A reader's own screens」). */
export function mergeWords(merge: (locale: string, words: Record<string, unknown>) => void, screens: readonly ConsoleScreen[]): void {
  for (const screen of screens) {
    for (const [locale, words] of screenWords(screen)) merge(locale, words);
  }
}
