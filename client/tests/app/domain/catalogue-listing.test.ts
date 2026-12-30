import { expect, test } from "bun:test";

import { listingEdit, listingForm, pictureFault } from "../../../apps/web/app/domain/catalogue-listing";

import type { CatalogueApp } from "../../../apps/web/shared/app-catalogue";

// What a listing edit sends of a plugin's pictures (docs/web.md, 「App catalogue」): only what changed, a kept picture by
// its hash, and what a chosen file is turned away for.

const kept = (sha256: string) => ({ sha256, type: "image/png" as const, width: 10, height: 10 });
// The form reads these fields of a plugin alone, so the rest is left out.
const app = {
  title: "Plugin A",
  description: "",
  titles: {},
  descriptions: {},
  listing: {
    category: null,
    details: {},
    icon: { svg: null, name: null, picture: kept("icon") },
    pictures: [kept("one"), kept("two")],
    links: { documentation: null, support: null, website: null, privacy: null },
    developer: null
  }
} as CatalogueApp;

test("an untouched form sends neither the icon nor the pictures", () => {
  expect(listingEdit(listingForm(app, "en"), listingForm(app, "en"), "en")).toBeNull();
});

test("a reorder keeps the hashes, and removing all sends an empty list", () => {
  const opened = listingForm(app, "en");

  expect(listingEdit(opened, { ...opened, pictures: opened.pictures.toReversed() }, "en")).toEqual({ language: "en", pictures: [{ sha256: "two" }, { sha256: "one" }] });
  expect(listingEdit(opened, { ...opened, pictures: [], iconPicture: null }, "en")).toEqual({ language: "en", icon: null, pictures: [] });
});

test("a chosen file travels as its bytes", () => {
  const opened = listingForm(null, "en");
  const chosen = { key: "new:1", type: "image/png" as const, sha256: null, data: "AAAA", bytes: 3 };

  expect(listingEdit(opened, { ...opened, iconPicture: chosen, pictures: [chosen] }, "en")).toEqual({ language: "en", icon: { picture: { data: "AAAA" } }, pictures: [{ data: "AAAA" }] });
});

test("a file is turned away for its type, its size, the count and the total", () => {
  const none = { count: 0, bytes: 0 };

  expect(pictureFault({ name: "a.gif", size: 1 }, "icon", none)).toBe("app_catalogue.error.picture_unreadable");
  expect(pictureFault({ name: "a.svg", size: 65 * 1024 }, "icon", none)).toBe("app_catalogue.error.picture_too_large");
  expect(pictureFault({ name: "a.PNG", size: 65 * 1024 }, "icon", none)).toBeNull();
  expect(pictureFault({ name: "a.png", size: 1 }, "introduction", { count: 8, bytes: 0 })).toBe("app_catalogue.error.picture_too_many");
  expect(pictureFault({ name: "a.png", size: 1024 * 1024 }, "introduction", { count: 4, bytes: 8 * 1024 * 1024 - 1 })).toBe("app_catalogue.error.picture_too_large");
});
