import { CONSOLE_LANGUAGES } from "#shared/languages";
import { WORDING_LANGUAGE } from "#shared/wording";

import { wordAt } from "./bundle-notices";
import { standingService } from "./console-manifests";

import type { AttachedBundle } from "./console-manifests";
import type { ConsoleLanguage } from "#shared/languages";

// A platform app's name in every console language (docs/web.md, 「App catalogue」): the names its extension states
// where they cover every console language, else its bundle's words at the manifest's title over what it states. The
// store shows a name as it is, never through the translator.

/** A bundle's words at a key in a language, else its English, else its source language's, or none. */
export function bundleWord(bundle: AttachedBundle, key: string, language: ConsoleLanguage): string | null {
  const path = key.split(".");

  for (const words of [bundle.words[language], bundle.words.en, bundle.words[WORDING_LANGUAGE]]) {
    const said = words === undefined ? undefined : wordAt(words as Record<string, unknown>, path);

    if (typeof said === "string" && said !== "") return said;
  }

  return null;
}

/** A bundle's words at a key by language, the languages it says nothing in left out. */
export function bundleWords(bundle: AttachedBundle, key: string): Record<string, string> {
  return Object.fromEntries(
    CONSOLE_LANGUAGES.flatMap((language) => {
      const said = bundleWord(bundle, key, language);

      return said === null ? [] : [[language, said]];
    })
  );
}

/** A platform app's names by language: those it states where they cover every console language, else its bundle's
 * over them. */
export function platformAppNames(app: string, stated: Record<string, string>): Record<string, string> {
  if (CONSOLE_LANGUAGES.every((language) => stated[language] !== undefined)) return stated;

  const bundle = standingService(app);

  return bundle === null ? stated : { ...stated, ...bundleWords(bundle, bundle.manifest.title) };
}
