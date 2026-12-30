import { expect, test } from "bun:test";

import { namedBy, ownScreenName, READ_NAME_SLOT, screenWords, withReadNames } from "../../../apps/web/app/domain/own-screen-names";

import type { ConsoleScreen } from "../../../apps/web/shared/console-bundles";

// The names of a reader's own screens (docs/web.md, 「Sidebar」, the my-apps section, and 「A reader's own screens」): the reader's
// locale's name where the screen's words carry it, else the maker's, the first language its words carry; a name read
// in the reader's language names its row and keeps the maker's beside it; and, in every language of the console's a
// screen carries no words in, a reader's own screen's standing as the maker's and a unit's screen's as its English.

function screen(name: string, words: ConsoleScreen["words"], personal = true): ConsoleScreen {
  return {
    name,
    title: `${name}.title`,
    icon: "i-material-symbols-apps",
    screenPath: `/my/${name.slice(3)}`,
    role: "member",
    module: "/module.js",
    stylesheet: null,
    words,
    counted: false,
    sidebarSection: "mine",
    ...(personal ? { personal: { reached: true } } : {})
  };
}

const ENGLISH = screen("my-ticket-board", { en: { "my-ticket-board": { title: "Ticket board" } } });
const BOTH = screen("my-notes", { en: { "my-notes": { title: "Notes" } }, ja: { "my-notes": { title: "Notes in ja" } } });

test("a reader's own screen is named in the reader's locale where its words carry it, else by the maker's", () => {
  expect(ownScreenName(BOTH, "ja")).toEqual({ key: "my-notes.title", text: "Notes in ja", own: true });
  expect(ownScreenName(BOTH, "ko")).toEqual({ key: "my-notes.title", text: "Notes", own: false });
  expect(ownScreenName(ENGLISH, "ko")).toEqual({ key: "my-ticket-board.title", text: "Ticket board", own: false });
  expect(ownScreenName(screen("my-notes", { en: { "my-notes": { title: "Notes" } } }, false), "ko")).toBeNull();
  expect(ownScreenName(screen("my-blank", { en: { "my-blank": {} } }), "ko")).toBeNull();
});

test("a name read in the reader's language names its row, drawn through its slot with the maker's beside it", () => {
  const names = new Map([["/my/ticket-board", { key: "my-ticket-board.title", text: "Read board", original: "Ticket board" }]]);
  const named = namedBy((key) => `pack:${key}`, names);
  const items = [
    { label: named("my-ticket-board.title"), to: "/my/ticket-board" },
    { label: named("my-notes.title"), to: "/my/notes" }
  ];
  const apps = { items, folded: items, count: 0 };
  const menus = { folders: [{ folder: { id: "mine", name: null, colour: null, order: "name" as const, apps: [] }, name: "Mine", ...apps }], hidden: apps };

  expect(named("my-ticket-board.title")).toBe("Read board");
  expect(named("my-notes.title")).toBe("pack:my-notes.title");
  const drawn = [
    { label: "Read board", to: "/my/ticket-board", slot: READ_NAME_SLOT, original: "Ticket board" },
    { label: "pack:my-notes.title", to: "/my/notes" }
  ];
  const read = withReadNames(menus, names);

  expect([read.folders[0]!.items, read.folders[0]!.folded, read.hidden.items]).toEqual([drawn, drawn, drawn]);
  expect(withReadNames(menus, new Map())).toBe(menus);
});

test("a language a screen carries no words in is filled, a reader's own by the maker's, a unit's by its English", () => {
  const ko = { "my-unit": { title: "Unit in ko" } };
  const en = { "my-unit": { title: "Unit in en" } };
  const filled = (words: ConsoleScreen["words"], personal: boolean) => Object.fromEntries(screenWords(screen("my-unit", words, personal)));

  expect(filled({ ko, en }, false)).toEqual({ ko, en, ja: en, "zh-CN": en });
  expect(filled({ ko }, false)).toEqual({ ko, en: ko, ja: ko, "zh-CN": ko });
  expect(filled({ ko, en }, true)).toEqual({ ko, en, ja: ko, "zh-CN": ko });
});

test("the search and the user menu name a reader's own screen by its reading, its original beside it", async () => {
  const { jumpGroups, screenGroup } = await import("../../../apps/web/app/domain/jump");
  const { accountItems, screensWithBundles } = await import("../../../apps/web/app/domain/screens");
  const names = new Map([["/my/ticket-board", { key: "my-ticket-board.title", text: "Read board", original: "Ticket board" }]]);
  const t = (key: string): string => (key === "common.label.original" ? "Original" : `pack:${key}`);
  const named = namedBy(t, names);
  const screens = screensWithBundles([ENGLISH, { ...ENGLISH, name: "my-menu", title: "my-menu.title", screenPath: "/my/menu", sidebarSection: "account" }]);
  const entry = screenGroup(named, screens, names).entries.find((one) => one.to === "/my/ticket-board")!;

  expect(entry).toMatchObject({ label: "Read board", original: "Ticket board", hidden: [{ label: "Original", text: "Ticket board" }] });

  // Typed, the maker's name finds the row, shown under it as the original it matched; the row is drawn through the slot
  // whose tooltip carries the original.
  const [found] = jumpGroups(named, [screenGroup(named, screens, names)], "ticket");

  expect(found!.items).toEqual([
    expect.objectContaining({ label: "Read board", slot: READ_NAME_SLOT, original: "Ticket board", description: "Original · Ticket board" })
  ]);

  const menuNames = new Map([["/my/menu", { key: "my-menu.title", text: "Read menu", original: "Menu" }]]);

  expect(accountItems(namedBy(t, menuNames), screens, {}, menuNames)).toEqual([
    expect.objectContaining({ label: "Read menu", to: "/my/menu", original: "Menu" })
  ]);
  expect(accountItems(t, screens)).toEqual([expect.not.objectContaining({ original: expect.anything() })]);
});
