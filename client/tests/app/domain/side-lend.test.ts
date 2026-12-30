import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createSSRApp, defineComponent, h, inject } from "vue";
import { renderToString } from "vue/server-renderer";

import { globalsRestoredAfter } from "../../support/globals";
import { closeSideDocument, holdSidePanel, openSideDocument, restoreSideDocuments, sideDocument, sidePlace, standAt } from "../../../apps/web/app/domain/side-documents";
import {
  CONSOLE_SIDE_PANEL,
  provideConsoleSidePanel,
  sideStandsWide,
  useLentTab,
  useLentTabs,
  useLentActions,
  type ConsoleSidePanelOffer,
  type LentSideTab
} from "../../../apps/web/app/domain/side-lend";

// The side panel lent to a screen a unit brings (docs/web.md, 「The side panel」): the screen's tabs stand in place of
// the console's own while it stands, and a place's open document is read in its tab that reads shares.

const PLACE_A = sidePlace("user:lend", "/screen-a/1");
const PLACE_B = sidePlace("user:lend", "/screen-a/2");
const held = new Map<string, string>();

globalsRestoredAfter(["window"]);
(globalThis as Record<string, unknown>).window = {
  location: { origin: "https://console.test" },
  localStorage: { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => held.set(key, value) }
};
// The documents are module state another file may have left, so each test starts at a place that holds none.
beforeEach(() => {
  held.clear();
  restoreSideDocuments();
  standAt(sidePlace("user:lend", "/none"));
});
afterAll(() => {
  for (const place of [PLACE_A, PLACE_B]) {
    standAt(place);
    closeSideDocument();
  }
});

const blank = defineComponent({ render: () => null });

function tabs(): LentSideTab[] {
  return [
    { value: "overview", label: "Overview", icon: "i-x", component: blank },
    { value: "notices", label: "Notices", icon: "i-x", count: 2, component: blank },
    { value: "artifacts", label: "Artifacts", icon: "i-x", shares: true, component: blank }
  ];
}

// The offer as a screen under the layout reads it, with the reveals it made counted.
async function offered(questions?: () => void, screenOf?: () => string): Promise<{ offer: ConsoleSidePanelOffer; revealed: () => number }> {
  let revealed = 0;
  let offer: ConsoleSidePanelOffer | undefined;
  const screen = defineComponent({
    setup() {
      offer = inject<ConsoleSidePanelOffer>(CONSOLE_SIDE_PANEL);

      return () => null;
    }
  });
  const layout = defineComponent({
    setup() {
      provideConsoleSidePanel(() => revealed++, questions, screenOf);

      return () => h(screen);
    }
  });

  await renderToString(createSSRApp(layout));
  if (offer === undefined) throw new Error("the layout offered no side panel");

  return { offer, revealed: () => revealed };
}

describe("the side panel lent to a screen", () => {
  test("lent tabs stand while the screen holds them, the first shown, and go with the release", async () => {
    const { offer } = await offered();
    const lent = useLentTabs();
    const shown = useLentTab();

    expect(lent.value).toBeNull();

    const release = offer.lend(tabs);

    expect(lent.value?.map((one) => one.value)).toEqual(["overview", "notices", "artifacts"]);
    expect(shown.value).toBe("overview");

    release();
    expect(lent.value).toBeNull();
    expect(shown.value).toBeNull();
  });

  test("a release from a screen already gone leaves the tabs the next screen lent", async () => {
    const { offer } = await offered();
    const first = offer.lend(tabs);
    const next = () => tabs().slice(0, 1);

    offer.lend(next);
    first();
    expect(useLentTabs().value?.map((one) => one.value)).toEqual(["overview"]);
    offer.lend(() => []);
  });

  test("choosing a tab shows it and reveals the panel", async () => {
    const { offer, revealed } = await offered();
    const release = offer.lend(tabs);

    offer.choose("notices");
    expect(useLentTab().value).toBe("notices");
    expect(revealed()).toBe(1);
    release();
  });

  test("each screen remembers the lent tab it chose, and another lending the same tabs opens the first", async () => {
    let screen = "screen-a";
    const { offer } = await offered(undefined, () => screen);
    const shown = useLentTab();

    const releaseA = offer.lend(tabs);

    expect(shown.value).toBe("overview");
    shown.value = "notices";
    expect(shown.value).toBe("notices");
    releaseA();

    screen = "screen-b";
    const releaseB = offer.lend(tabs);

    expect(shown.value).toBe("overview");
    offer.choose("artifacts");
    expect(shown.value).toBe("artifacts");
    releaseB();

    screen = "screen-a";
    const backA = offer.lend(tabs);

    expect(shown.value).toBe("notices");
    backA();

    screen = "screen-b";
    const backB = offer.lend(tabs);

    expect(shown.value).toBe("artifacts");
    backB();
  });

  test("a place's document is read in the tab that reads shares, and another place shows the tab last chosen", async () => {
    const { offer } = await offered(undefined, () => "screen-c");
    const release = offer.lend(tabs);
    const shown = useLentTab();

    standAt(PLACE_A);
    shown.value = "notices";
    openSideDocument("/share/a", "A");
    expect(shown.value).toBe("artifacts");

    standAt(PLACE_B);
    expect(shown.value).toBe("notices");
    standAt(PLACE_A);
    expect(shown.value).toBe("artifacts");

    offer.choose("overview");
    expect(shown.value).toBe("overview");
    shown.value = "artifacts";
    standAt(PLACE_B);
    expect(shown.value).toBe("overview");
    release();
  });

  test("closing the document returns to the tab it was opened from", async () => {
    const { offer } = await offered(undefined, () => "screen-d");
    const release = offer.lend(tabs);
    const unhold = holdSidePanel({ read: () => ({ folded: false, drawer: false, seen: true }), putBack: () => {} });

    standAt(PLACE_A);

    for (const tab of ["notices", "artifacts"]) {
      useLentTab().value = tab;
      openSideDocument("/share/a", "A");
      closeSideDocument();
      expect(sideDocument.value).toBeNull();
      expect(useLentTab().value).toBe(tab);
    }

    unhold();
    release();
  });

  test("the way to questions is offered only where the layout gives one", async () => {
    let asked = 0;

    expect((await offered()).offer.openQuestions).toBeUndefined();

    (await offered(() => asked++)).offer.openQuestions?.();
    expect(asked).toBe(1);
  });
});

describe("the side panel's width", () => {
  const shown = { lent: false, tab: "artifacts", shares: false, opened: false };

  test("the artifacts tab widens once a document is open in it", () => {
    expect(sideStandsWide(shown)).toBe(false);
    expect(sideStandsWide({ ...shown, opened: true })).toBe(true);
    expect(sideStandsWide({ ...shown, tab: "notices", opened: true })).toBe(false);
  });

  test("a lent tab widens only where it reads shares and a document is open", () => {
    const lent = { ...shown, lent: true, shares: true };

    expect(sideStandsWide(lent)).toBe(false);
    expect(sideStandsWide({ ...lent, opened: true })).toBe(true);
    expect(sideStandsWide({ ...lent, shares: false, opened: true })).toBe(false);
  });

  test("lends the screen's acts beside its tabs and takes them back with them", async () => {
    const { offer } = await offered();
    const act = { label: "Settings", icon: "i-x", onSelect: () => {} };
    const release = offer.lend(tabs, () => [act]);

    expect(useLentActions().value).toEqual([act]);
    release();
    expect(useLentActions().value).toEqual([]);
  });
});
