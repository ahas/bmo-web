import { readerMay, readerOf } from "./console-manifests";
import { ownerHeaders } from "./owner-key";
import { roadFetch } from "./road";
import { unitHeaders } from "./units";

import type { SignedIn } from "./accounts";
import type { AttachedBundle } from "./console-manifests";

// Where a room a unit holds stands in the console (docs/web.md, 「A room a unit holds」): the console asks the holding
// unit, as itself, at the address its manifest names for the sidebar count, with the room beside it.

const PLACE_TIMEOUT_MS = 3000;

// A place is a plain path at or below the unit's own screen: no query, no hash and no dot segment.
function underScreen(place: unknown, screenPath: string): string | null {
  if (typeof place !== "string" || (place !== screenPath && !place.startsWith(`${screenPath}/`))) return null;

  return new URL(place, "http://console").pathname === place ? place : null;
}

/** The console address a held room stands at for a reader, or null where the holding unit names none. */
export async function readRoomPlace(signed: SignedIn, holder: string, chatId: number, bundles: readonly AttachedBundle[], fetcher: (input: string | URL | Request, init?: RequestInit) => Promise<Response> = roadFetch): Promise<string | null> {
  const bundle = bundles.find((one) => one.manifest.serviceName === holder);
  const declared = bundle?.manifest.sidebarUnread;

  if (bundle === undefined || declared === undefined || !readerMay(readerOf(signed), bundle.manifest)) return null;

  try {
    const response = await fetcher(`${bundle.unit.address}${declared.path}${declared.path.includes("?") ? "&" : "?"}room=${chatId}`, {
      headers: { accept: "application/json", ...unitHeaders(bundle.unit), ...ownerHeaders(signed) },
      signal: AbortSignal.timeout(PLACE_TIMEOUT_MS)
    });

    if (!response.ok) return null;

    const answer = (await response.json()) as { place?: unknown } | null;

    return underScreen(answer?.place, bundle.manifest.screenPath);
  } catch {
    // A unit that could not be reached, or answered what does not read, names no place.
    return null;
  }
}
