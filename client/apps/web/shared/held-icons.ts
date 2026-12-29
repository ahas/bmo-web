// The icon sets the console's server holds whose marks take the text's colour. A name that arrives as data is
// drawn only from these, since the server asks no outside service for a set it lacks.
const HELD_SETS = ["material-symbols", "simple-icons"];

/** A name of a held set, in either spelling an icon is named by, a class or a set and a name
 * parted by a colon, else the fallback. */
export function heldIcon(name: string | null, fallback: string): string {
  const held = name !== null && HELD_SETS.some((set) => name.startsWith(`i-${set}-`) || name.startsWith(`${set}:`));

  return held ? name : fallback;
}

// The mark of a unit's screen or panel whose manifest names one no held set carries.
export const UNIT_ICON = "i-material-symbols-extension-outline";
