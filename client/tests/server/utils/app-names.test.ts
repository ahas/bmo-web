import { afterEach, expect, test } from "bun:test";

import { shownText } from "../../../apps/web/app/domain/app-catalogue";
import { platformAppNames } from "../../../apps/web/server/utils/app-names";
import { catalogueAppOf } from "../../../apps/web/server/utils/app-catalogue";
import { appName } from "../../../apps/web/server/utils/apps";
import { attachBundles } from "../../../apps/web/server/utils/console-manifests";
import { manifestOf } from "../../support/console-manifest";
import { speakBy, WORDING_LANGUAGE } from "../../../apps/web/shared/wording";

import type { ChainKindView } from "../../../apps/web/server/utils/account-service";
import type { CatalogueApp } from "../../../apps/web/shared/app-catalogue";

// A platform app's name in every console language (docs/web.md, 「App catalogue」): what its extension states where it
// covers every language, else its bundle's words at the manifest's title, English and then the source language's where a
// language carries none, and what it states for an app whose service brings no bundle. The same order names an app on
// the screens that switch it.

afterEach(() => {
  attachBundles([]);
  speakBy(() => WORDING_LANGUAGE);
});

function attach(words: Record<string, Record<string, unknown>>): void {
  attachBundles([{ manifest: manifestOf("unit-a"), unit: { address: "http://127.0.0.1:1", token: null }, words }]);
}

const KOREAN = { "unit-a": { title: "Unit A in ko" } };
const ENGLISH = { "unit-a": { title: "Unit A in en" } };

test("names an app by its bundle's words in each language, English and then the source's where one carries none", () => {
  attach({ ko: KOREAN, en: ENGLISH });
  expect(platformAppNames("unit-a", {})).toEqual({ ko: "Unit A in ko", en: "Unit A in en", ja: "Unit A in en", "zh-CN": "Unit A in en" });

  attach({ ko: KOREAN });
  expect(platformAppNames("unit-a", {})).toEqual({ ko: "Unit A in ko", en: "Unit A in ko", ja: "Unit A in ko", "zh-CN": "Unit A in ko" });
});

test("names a switched app in the reader's language, else in English, by its bundle or what its publisher declared", () => {
  const kind = { titles: { ko: "Declared in ko", en: "Declared in en" } } as Partial<ChainKindView> as ChainKindView;

  speakBy(() => "ja");
  attach({ ko: KOREAN, en: ENGLISH });
  expect(appName("unit-a", kind).title).toBe("Unit A in en");
  expect(appName("unit-b", kind).title).toBe("Declared in en");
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
  expect(namesOf({ en: "Unit A in en" })).toEqual({ ko: "Screen in ko", en: "Screen in en", ja: "Screen in en", "zh-CN": "Screen in en" });
});
