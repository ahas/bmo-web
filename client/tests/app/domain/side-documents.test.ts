import { beforeEach, describe, expect, test } from "bun:test";

import {
  artifactsStand,
  documentShown,
  closeSideDocument,
  holdSidePanel,
  moveSideDocument,
  openSideDocument,
  restoreSideDocuments,
  showSideDocument,
  sideDocument,
  sidePlace,
  standAt,
  standEmpty
} from "../../../apps/web/app/domain/side-documents";
import { globalsRestoredAfter } from "../../support/globals";

// The documents the side panel holds, one per place (docs/web.md, 「The side panel」).

const KEY = "bmo-web.side-documents";
const A = sidePlace("user:1", "/rooms/1");
const B = sidePlace("user:1", "/project/2");

let held = new Map<string, string>();
let refused = false;

globalsRestoredAfter(["window"]);
(globalThis as Record<string, unknown>).window = {
  location: { origin: "https://console.test" },
  localStorage: {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (refused) throw new Error("refused");
      held.set(key, value);
    }
  }
};

// Stands at a place with the kept list read anew, as a page loaded there does.
function loadedAt(place: string): void {
  restoreSideDocuments();
  standAt(place);
}

beforeEach(() => {
  held = new Map();
  refused = false;
  standAt(sidePlace(null, "/"));
  restoreSideDocuments();
});

describe("the side panel's documents", () => {
  test("a document opened in one place stays there and is back on return", () => {
    loadedAt(A);
    openSideDocument("/share/a", "A");

    standAt(B);
    expect(sideDocument.value).toBeNull();
    expect(artifactsStand.value).toBe(false);

    standAt(sidePlace("user:1", "/rooms/1/"));
    expect(sideDocument.value).toEqual({ href: "/share/a", title: "A" });
    expect(documentShown.value).toBe(true);
  });

  test("a reload reads back the document and the tab left, and another login sees neither", () => {
    loadedAt(A);
    openSideDocument("/share/a", "A");
    showSideDocument(false);

    const kept = held.get(KEY) ?? "";

    held = new Map();
    restoreSideDocuments();
    expect(sideDocument.value).toBeNull();

    held.set(KEY, kept);
    restoreSideDocuments();
    expect(sideDocument.value?.href).toBe("/share/a");
    expect(artifactsStand.value).toBe(false);

    standAt(sidePlace("user:2", "/rooms/1"));
    expect(sideDocument.value).toBeNull();
  });

  test("closing empties that place alone, and a place another tab wrote stays", () => {
    loadedAt(B);
    openSideDocument("/share/b", "B");

    const other = held.get(KEY) ?? "[]";

    held = new Map();
    loadedAt(A);
    openSideDocument("/share/a", "A");
    held.set(KEY, JSON.stringify([...JSON.parse(held.get(KEY) ?? "[]"), ...JSON.parse(other)]));
    closeSideDocument();
    expect(sideDocument.value).toBeNull();

    loadedAt(B);
    expect(sideDocument.value?.href).toBe("/share/b");
  });

  test("an empty tab chosen by hand neither follows elsewhere nor stands again on return", () => {
    loadedAt(A);
    standEmpty();
    expect(artifactsStand.value).toBe(true);

    standAt(B);
    expect(artifactsStand.value).toBe(false);
    standAt(A);
    expect(artifactsStand.value).toBe(false);
  });

  test("a kept entry that is malformed or leads elsewhere is dropped, the others kept", () => {
    const entry = (path: string, href: unknown) => [sidePlace("user:1", path), { href, title: "t", shown: true }];

    held.set(KEY, JSON.stringify([null, entry("/a", "http://["), entry("/b", "https://elsewhere.test/x"), entry("/c", 3), entry("/d", "/share/d")]));
    loadedAt(sidePlace("user:1", "/d"));
    expect(sideDocument.value?.href).toBe("/share/d");

    for (const path of ["/a", "/b", "/c"]) {
      standAt(sidePlace("user:1", path));
      expect(sideDocument.value).toBeNull();
    }

    held.set(KEY, "{");
    restoreSideDocuments();
    standAt(sidePlace("user:1", "/d"));
    expect(sideDocument.value).toBeNull();
  });

  test("a room given another number takes its document, unless the new number holds one", () => {
    loadedAt(A);
    openSideDocument("/share/a", "A");

    moveSideDocument("/rooms/1", "/rooms/9");
    expect(sideDocument.value?.href).toBe("/share/a");
    standAt(sidePlace("user:1", "/rooms/9"));
    expect(sideDocument.value?.href).toBe("/share/a");
    standAt(A);
    expect(sideDocument.value).toBeNull();

    openSideDocument("/share/new", "New");
    moveSideDocument("/rooms/9", "/rooms/1");
    expect(sideDocument.value?.href).toBe("/share/new");
    standAt(sidePlace("user:1", "/rooms/9"));
    expect(sideDocument.value).toBeNull();
  });

  test("closing puts the panel back as it stood before the first document, also after a reload", () => {
    const look = { folded: true, drawer: false, seen: false };
    const putBack: unknown[] = [];
    const release = holdSidePanel({ read: () => ({ ...look }), putBack: (before) => putBack.push(before) });

    loadedAt(A);
    standEmpty();
    openSideDocument("/share/a", "A");
    Object.assign(look, { folded: false, seen: true });
    openSideDocument("/share/a2", "A2");
    loadedAt(B);
    loadedAt(A);
    closeSideDocument();
    expect(putBack).toEqual([{ folded: true, drawer: false, blank: true }]);
    expect(artifactsStand.value).toBe(true);
    release();
  });

  test("a document the panel is folded over is not what the next one inherits from", () => {
    const look = { folded: false, drawer: false, seen: true };
    const putBack: unknown[] = [];
    const release = holdSidePanel({ read: () => ({ ...look }), putBack: (before) => putBack.push(before) });

    loadedAt(A);
    openSideDocument("/share/a", "A");
    Object.assign(look, { folded: true, seen: false });
    openSideDocument("/share/a2", "A2");
    closeSideDocument();
    expect(putBack).toEqual([{ folded: true, drawer: false, blank: false }]);
    release();
  });

  test("a document kept without the look before it, or with a broken one, closes and leaves the panel", () => {
    const putBack: unknown[] = [];
    const release = holdSidePanel({ read: () => ({ folded: false, drawer: false, seen: false }), putBack: (before) => putBack.push(before) });
    const kept = { href: "/share/a", title: "A", shown: true };

    for (const record of [kept, { ...kept, before: { folded: "yes" } }]) {
      held.set(KEY, JSON.stringify([[A, record]]));
      loadedAt(A);
      expect(sideDocument.value?.href).toBe("/share/a");
      closeSideDocument();
      expect(sideDocument.value).toBeNull();
    }

    expect(putBack).toEqual([]);
    release();
  });

  test("a browser that refuses storage keeps every place in memory", () => {
    refused = true;
    loadedAt(A);
    openSideDocument("/share/a", "A");
    standAt(B);
    openSideDocument("/share/b", "B");

    standAt(A);
    expect(sideDocument.value?.href).toBe("/share/a");

    refused = false;
    openSideDocument("/share/a2", "A2");
    loadedAt(B);
    expect(sideDocument.value?.href).toBe("/share/b");
  });
});
