import { markdownParts } from "#shared/markdown-parts";
import { skillName } from "#shared/personal-skills";

// A persona as a plugin item: the name it is filed under, its file in a version's source, and the placeholders its
// text may not be shared with, as the agency refuses them.

const PLACEHOLDER = /\{\{([a-z0-9-]+(?:\.[a-z0-9-]+)*)\}\}/g;

/** A supervisor's name where a plugin item may bear it, else one made from its bytes, the same every time. */
export function personaPartName(supervisor: string): string {
  if (skillName(supervisor)) return supervisor;

  const bytes = Array.from(new TextEncoder().encode(supervisor), (byte) => byte.toString(16).padStart(2, "0"));

  return `persona-${bytes.join("")}`.slice(0, 64);
}

export function unfilledPlaceholders(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(PLACEHOLDER), (found) => found[1]!))];
}

/** The persona's words a version's source holds under an item's folder; null where it holds none. */
export function personaText(files: Record<string, string>, folder: string): string | null {
  const file = files[folder === "" ? "persona.md" : `${folder}/persona.md`];

  return file === undefined ? null : markdownParts(file).body.trimEnd();
}
