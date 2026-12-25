import { afterEach, expect, test } from "bun:test";

import { shownText } from "../../../apps/web/app/domain/app-catalogue";
import { platformAppNames } from "../../../apps/web/server/utils/app-names";
import { catalogueAppOf } from "../../../apps/web/server/utils/app-catalogue";
import { attachBundles } from "../../../apps/web/server/utils/console-manifests";
import { manifestOf } from "../../support/console-manifest";

import type { CatalogueApp } from "../../../apps/web/shared/app-catalogue";

// A platform app's name in every console language (docs/web.md, 「App catalogue」): what its extension states where it
// covers every language, else its bundle's words at the manifest's title, the source language's where a language carries
// none, and what it states for an app whose service brings no bundle.

afterEach(() => attachBundles([]));

test("names an app by its bundle's words in each language, the source's where one carries none", () => {
  attachBundles([
    {
      manifest: manifestOf("unit-a"),
      unit: { address: "http://127.0.0.1:1", token: null },
      words: { ko: { "unit-a": { title: "Unit A in ko" } }, en: { "unit-a": { title: "Unit A in en" } } }
    }
  ]);

  expect(platformAppNames("unit-a", {})).toEqual({ ko: "Unit A in ko", en: "Unit A in en", ja: "Unit A in ko", "zh-CN": "Unit A in ko" });
});

test("names a built-in app that brings no bundle by what its extension states, beside its own description", () => {
  const read = catalogueAppOf({ name: "unit-b", builtIn: true, titles: { en: "Unit B", ko: "Unit B in ko" } } as Partial<CatalogueApp> as CatalogueApp);
  const shown = shownText({ ...read, title: "unit-b", description: "What it does." }, "ko");

  expect([shown.title, shown.description]).toEqual(["Unit B in ko", "What it does."]);
});

test("names a built-in app by what it states only where that covers every console language, else by its bundle", () => {
  attachBundles([
    {
      manifest: manifestOf("unit-a"),
      unit: { address: "http://127.0.0.1:1", token: null },
      words: { ko: { "unit-a": { title: "Screen in ko" } }, en: { "unit-a": { title: "Screen in en" } } }
    }
  ]);

  const namesOf = (titles: Record<string, string>) =>
    catalogueAppOf({ name: "unit-a", builtIn: true, titles } as Partial<CatalogueApp> as CatalogueApp).names;
  const every = { ko: "Unit A in ko", en: "Unit A in en", ja: "Unit A in ja", "zh-CN": "Unit A in zh" };

  expect(namesOf(every)).toEqual(every);
  expect(namesOf({ en: "Unit A in en" })).toEqual({ ko: "Screen in ko", en: "Screen in en", ja: "Screen in ko", "zh-CN": "Screen in ko" });
});
