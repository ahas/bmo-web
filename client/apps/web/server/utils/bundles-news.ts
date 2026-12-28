import type { AttachedBundle } from "./console-manifests";

/** The console's word that the screens attached may have changed. It carries nothing, since which screens a reader
 * may open is each reader's own: each tab reads its own list again (`docs/web.md`, 「Screens a unit brings」). */
export const BUNDLES_WORD = "console-bundles";

/** Hears each reading of the manifests and says the word where what a list of screens is made from has moved: the
 * bundles attached, the screens gone silent, or whether every unit has answered. */
export function bundlesTeller(say: () => void): (bundles: readonly AttachedBundle[], silent: readonly AttachedBundle[], everyAnswered: boolean) => void {
  let told: string | null = null;

  return (bundles, silent, everyAnswered) => {
    // A bundle's object is changed in place between readings, so what it says is compared, not which object it is.
    const attached = bundles
      .toSorted((one, other) => one.manifest.name.localeCompare(other.manifest.name))
      .map(({ manifest, words, section, tabbed }) => ({ manifest, words, section, tabbed }));
    const read = JSON.stringify({ attached, silent: silent.map(({ manifest }) => manifest.name).toSorted(), everyAnswered });

    if (read === told) return;

    told = read;
    say();
  };
}
