import { appGateOf } from "../utils/app-gate";
import { offApps } from "../utils/apps-off";
import { attachedBundles, everyUnitAnswered, readerMay, readerOf, screenOf, sharePage, silentBundles } from "../utils/console-manifests";
import { readScreens } from "../utils/personal-screens";

import { roleAllows } from "bmo-ui/shared/console-manifest";

import { ANY_UNANSWERED, OFF_HEADER, OWN_UNANSWERED, UNANSWERED_HEADER } from "#shared/console-bundles";

import type { ConsoleScreen } from "#shared/console-bundles";

// The console bundles a reader may open (docs/web.md, 「Screens a unit brings」): those whose manifest's role the
// signed-in reader's role allows, leaving out one that asks for the owner key where the login has no user, each in the
// section its manifest names for the reader's role, and leaving out every app the delegation chain does not stand on
// for them, and after them the reader's own screens (docs/web.md, 「A reader's own screens」), in the my-apps section. With no session,
// the one bundle whose share page the asked `path` stands under — the one with the longest
// screen path, where one screen path stands under another (bmo-ui's `docs/console-bundles.md`, 「Share pages」) — and
// nothing else of any manifest.
//
// An app switched off for the deployment is in nobody's list; the `Screens-Off` header names those of them the reader's
// role opens.
//
// A signed-in reader's list may lack screens whose source did not answer, which a page already holding them keeps:
// the `Screens-Unanswered` header names them, comma-separated, `*` standing for any screen while some unit has not
// answered and `my-` for the reader's own.
export default defineEventHandler(async (event): Promise<ConsoleScreen[]> => {
  const baseURL = useRuntimeConfig().app.baseURL;
  const session = await getUserSession(event);

  if (session.user === undefined) {
    const path = String(getQuery(event).path ?? "");

    return attachedBundles()
      .filter((bundle) => sharePage(bundle.manifest, path))
      .toSorted((one, other) => other.manifest.screenPath.length - one.manifest.screenPath.length)
      .slice(0, 1)
      .map((bundle) => ({ ...screenOf(bundle, baseURL, null), title: "", icon: "" }));
  }

  const signed = await signedInUser(event);
  const reader = readerOf(signed);
  // The four are read at once, before anything is awaited, so the headers speak of the list they go with.
  const allowed = attachedBundles().filter((bundle) => readerMay(reader, bundle.manifest));
  const silent = silentBundles().filter((bundle) => readerMay(reader, bundle.manifest));
  const unanswered = everyUnitAnswered() ? [] : [ANY_UNANSWERED];
  const off = offApps().filter((app) => roleAllows(reader.role, app.role)).map((app) => app.screen);
  const gate = appGateOf(event, signed);

  const units = (await gate.openBundles(allowed)).map((bundle) => screenOf(bundle, baseURL, reader.role));
  const kept = [...(await gate.openBundles(silent)), ...(await gate.unansweredBundles([...allowed, ...silent]))];
  const read = await readScreens(signed, true);
  const own = (read ?? []).map((bundle): ConsoleScreen => ({
    ...screenOf({ manifest: bundle.manifest, words: bundle.words, unit: { address: "", token: null } }, baseURL, reader.role),
    // A reader's own screen reaches no service but its own, so none of it is drawn on another's.
    panels: undefined,
    sidebarSection: "mine",
    personal: { reached: bundle.reached }
  }));

  unanswered.push(...new Set(kept.map((bundle) => bundle.manifest.name)));
  if (read === null) unanswered.push(OWN_UNANSWERED);
  if (unanswered.length > 0) setResponseHeader(event, UNANSWERED_HEADER, unanswered.join(","));
  if (off.length > 0) setResponseHeader(event, OFF_HEADER, off.join(","));

  return [...units, ...own];
});
