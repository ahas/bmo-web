import type { FolderColour } from "#shared/sidebar-layout";

// The colour a folder's mark is drawn in, in the light and in the dark mode. Each class stands written out, since the
// stylesheet is built from the words in this file.
export const FOLDER_TONES: Readonly<Record<FolderColour, string>> = {
  red: "text-red-700 dark:text-red-400",
  orange: "text-orange-700 dark:text-orange-400",
  amber: "text-amber-700 dark:text-amber-400",
  emerald: "text-emerald-700 dark:text-emerald-400",
  teal: "text-teal-700 dark:text-teal-400",
  sky: "text-sky-700 dark:text-sky-400",
  violet: "text-violet-700 dark:text-violet-400",
  pink: "text-pink-700 dark:text-pink-400"
};

/** A folder's mark, plain where the reader gave the folder no colour. */
export function folderTone(colour: FolderColour | null): string {
  return colour === null ? "text-muted" : FOLDER_TONES[colour];
}

// The same colours as the dots a colour is chosen by.
export const FOLDER_SWATCHES: Readonly<Record<FolderColour, string>> = {
  red: "bg-red-700 dark:bg-red-400",
  orange: "bg-orange-700 dark:bg-orange-400",
  amber: "bg-amber-700 dark:bg-amber-400",
  emerald: "bg-emerald-700 dark:bg-emerald-400",
  teal: "bg-teal-700 dark:bg-teal-400",
  sky: "bg-sky-700 dark:bg-sky-400",
  violet: "bg-violet-700 dark:bg-violet-400",
  pink: "bg-pink-700 dark:bg-pink-400"
};

// Each colour's name in the pack.
export const FOLDER_COLOUR_NAMES: Readonly<Record<FolderColour, string>> = {
  red: "screens.label.folder_colour_red",
  orange: "screens.label.folder_colour_orange",
  amber: "screens.label.folder_colour_amber",
  emerald: "screens.label.folder_colour_emerald",
  teal: "screens.label.folder_colour_teal",
  sky: "screens.label.folder_colour_sky",
  violet: "screens.label.folder_colour_violet",
  pink: "screens.label.folder_colour_pink"
};
