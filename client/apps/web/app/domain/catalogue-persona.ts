import { markdownParts } from "#shared/markdown-parts";

// A persona as a plugin item, filed under its supervisor's name: its file in a version's source, and the placeholders its
// text may not be shared with, as the agency refuses them.

const PLACEHOLDER = /\{\{([a-z0-9-]+(?:\.[a-z0-9-]+)*)\}\}/g;

export function unfilledPlaceholders(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(PLACEHOLDER), (found) => found[1]!))];
}

/** The persona's words a version's source holds under an item's folder; null where it holds none. */
export function personaText(files: Record<string, string>, folder: string): string | null {
  const file = files[folder === "" ? "persona.md" : `${folder}/persona.md`];

  return file === undefined ? null : markdownParts(file).body.trimEnd();
}
