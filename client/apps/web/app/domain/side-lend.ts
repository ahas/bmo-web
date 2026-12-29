import { computed, provide, shallowRef } from "vue";

import { documentShown, dropSideDocument, showSideDocument, sideDocument, standEmpty } from "./side-documents";

import type { Component, ComputedRef, InjectionKey } from "vue";
import type { LentAction } from "~/domain/todo-lend";

/** The key a screen a unit brings borrows the console's side panel by (docs/web.md, 「The side panel」): where it is
 *  provided, the screen lends the panel tabs of its own, which stand in place of the console's three while the screen
 *  stands, and draws no right-hand panel of its own. */
export const CONSOLE_SIDE_PANEL = "bmo-console-side-panel";

/** One tab a screen lends the panel: its value, label and icon, a count drawn as a badge on the tab and on the folded
 *  strip, `shares` for the one a share page a link opens is read in, and the component drawn under it with its props. */
export interface LentSideTab {
  value: string;
  label: string;
  icon: string;
  count?: number;
  shares?: boolean;
  component: Component;
  props?: Record<string, unknown>;
}

/** What the console offers a screen of its side panel. `lend` takes the screen's tabs, read again as they change,
 *  and, where given, a read of the screen's acts, drawn as buttons at the end of the tab row,
 *  and answers the release the screen calls as it goes; `choose` shows one lent tab, the panel unfolded or its drawer
 *  opened; `openQuestions`, offered where the reader answers questions, opens the place they are answered in. */
export interface ConsoleSidePanelOffer {
  lend: (tabs: () => LentSideTab[], actions?: () => LentAction[]) => () => void;
  choose: (value: string) => void;
  openQuestions?: () => void;
}

/** Where the panel a lent tab is drawn in stands, provided by the panel to what it draws. */
export const SIDE_PLACE: InjectionKey<"aside" | "drawer"> = Symbol("side-place");

// The tabs lent by the screen standing now, none while no screen lends any; one set at a time, the last lent.
const lender = shallowRef<(() => LentSideTab[]) | null>(null);
const lenderActs = shallowRef<(() => LentAction[]) | null>(null);
// The lent tab shown, kept per screen in this browser, as the console panel's own tab is kept.
const LENT_TAB_KEY = "bmo-web.lent-side-tab";
// The scope of a screen that names none of its own, as a test's layout does.
const DEFAULT_SCREEN = "";
const chosen = shallowRef<string | null>(null);
// The choices each screen left on its lent tabs, kept in memory and in the browser it chose them in.
const choices = new Map<string, string>();
let choicesRead = false;
let lenderScreen: string | null = null;

function readChoices(): void {
  if (choicesRead || !import.meta.client) return;

  choicesRead = true;

  try {
    const raw = window.localStorage.getItem(LENT_TAB_KEY);

    if (raw === null) return;

    const held: unknown = JSON.parse(raw);

    if (held === null || typeof held !== "object" || Array.isArray(held)) return;

    for (const [screen, value] of Object.entries(held as Record<string, unknown>)) {
      if (typeof value === "string") choices.set(screen, value);
    }
  } catch {
    // A browser that refuses storage keeps each choice in memory for this visit.
  }
}

function rememberChoice(screen: string, value: string): void {
  choices.set(screen, value);

  if (!import.meta.client) return;

  try {
    window.localStorage.setItem(LENT_TAB_KEY, JSON.stringify(Object.fromEntries(choices)));
  } catch {
    // A browser that refuses storage still keeps the choice for this visit.
  }
}

/** The tabs lent now, `null` while no screen lends any. */
export function useLentTabs(): ComputedRef<LentSideTab[] | null> {
  return computed(() => {
    const tabs = lender.value?.() ?? [];

    return tabs.length > 0 ? tabs : null;
  });
}

/** The acts lent beside the tabs. */
export function useLentActions(): ComputedRef<LentAction[]> {
  return computed(() => lenderActs.value?.() ?? []);
}

// The lent tab that reads shares, where the screen standing now lends one.
function sharingTab(): LentSideTab | undefined {
  return lender.value?.().find((one) => one.shares === true);
}

// The place's open document is read in the tab that reads shares, so choosing that tab stands on the document and
// leaves the screen's kept choice as it was.
function choose(value: string): void {
  if (sideDocument.value !== null && sharingTab()?.value === value) {
    showSideDocument(true);

    return;
  }

  chosen.value = value;
  rememberChoice(lenderScreen ?? DEFAULT_SCREEN, value);
  showSideDocument(false);
}

/** Closes the place's document: the lent tab that reads shares stays on its own list, else the artifacts tab stands
 * empty. */
export function closeSideDocument(): void {
  const reading = sharingTab();

  dropSideDocument();

  if (reading === undefined) standEmpty();
  else choose(reading.value);
}

/** The lent tab shown: the one that reads shares where this place stands on its document, else the one chosen where
 * it is still lent, else the first. */
export function useLentTab() {
  const tabs = useLentTabs();

  return computed<string | null>({
    get: () => {
      const lent = tabs.value;

      if (lent === null) return null;

      const reading = documentShown.value ? lent.find((one) => one.shares === true) : undefined;

      if (reading !== undefined) return reading.value;

      return lent.some((one) => one.value === chosen.value) ? chosen.value : (lent[0]?.value ?? null);
    },
    set: (next) => {
      if (next !== null) choose(next);
    }
  });
}

/** Whether the side panel stands at the artifacts tab's wide width, which it does only for a document actually open:
 *  the console's own artifacts tab with a page in it, or the lent tab that reads shares with one. */
export function sideStandsWide(shown: { lent: boolean; tab: string; shares: boolean; opened: boolean }): boolean {
  return shown.opened && (shown.lent ? shown.shares : shown.tab === "artifacts");
}

/** Offers the side panel to every screen under the layout. `reveal` shows the panel wherever it stands: unfolded
 *  beside the page, or its drawer opened on a narrow screen. `screenOf` names the screen standing now, whose choice
 *  is kept apart from every other screen's. */
export function provideConsoleSidePanel(reveal: () => void, openQuestions?: () => void, screenOf?: () => string): void {
  provide<ConsoleSidePanelOffer>(CONSOLE_SIDE_PANEL, {
    lend: (tabs, actions) => {
      const screen = screenOf?.() ?? DEFAULT_SCREEN;

      readChoices();
      lenderScreen = screen;
      chosen.value = choices.get(screen) ?? null;
      lender.value = tabs;
      lenderActs.value = actions ?? null;

      return () => {
        if (lender.value === tabs) {
          lender.value = null;
          lenderActs.value = null;
          lenderScreen = null;
        }
      };
    },
    choose: (value) => {
      choose(value);
      reveal();
    },
    ...(openQuestions === undefined ? {} : { openQuestions })
  });
}
