import { CONSOLE_LANGUAGES } from "#shared/languages";
import { WORDING_LANGUAGE } from "#shared/wording";

import { wordAt } from "./bundle-notices";
import { attachedService } from "./console-manifests";

import type { ConsoleLanguage } from "#shared/languages";

// A platform app's name in every console language (docs/web.md, 「App catalogue」): the name the sidebar reads, its
// bundle's words at the manifest's title, merged into the console's pack. An app whose service brings no bundle is
// named by what its extension states. The store shows a name as it is, never through the translator.

/** The name an app's bundle gives it in a language, its source language's where it carries none there, or none. */
function bundleName(app: string, language: ConsoleLanguage): string | null {
  const bundle = attachedService(app);

  if (bundle === null) return null;

  const path = bundle.manifest.title.split(".");

  for (const words of [bundle.words[language], bundle.words[WORDING_LANGUAGE]]) {
    const said = words === undefined ? undefined : wordAt(words as Record<string, unknown>, path);

    if (typeof said === "string" && said !== "") return said;
  }

  return null;
}

/** A platform app's name in each console language by its bundle, by its key; empty where it brings none. */
export function platformAppNames(app: string): Record<string, string> {
  const names: Record<string, string> = {};

  for (const language of CONSOLE_LANGUAGES) {
    const name = bundleName(app, language);

    if (name !== null) names[language] = name;
  }

  return names;
}
