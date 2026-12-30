import { pictureHash } from "#shared/app-catalogue";
import { drawnStep, WIDTH_FIELD } from "#shared/drawn-pictures";
import { wording } from "#shared/wording";

import { cataloguePicture } from "./app-catalogue";
import { drawnCopy } from "./drawn-pictures";
import { fail } from "./fail";

import type { H3Event } from "h3";

// What a picture is answered with beside its type: opened by its own address, an SVG runs nothing.
export const PICTURE_HEADERS = {
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  "cache-control": "private, max-age=31536000, immutable"
};

/** A plugin's picture as the browser is answered it: of the app named, else of a preview or a public list; a raster
 * asked at a width is its drawn copy, an SVG goes out as kept. */
export async function answerCataloguePicture(event: H3Event, app: string | null): Promise<Response> {
  const sha256 = getRouterParam(event, "sha256");

  if (!pictureHash(sha256)) throw fail(400, wording("app_catalogue.error.picture_unread"));

  const query = getQuery(event);
  const picture = await cataloguePicture(await signedInUser(event), app, sha256, query.company);
  const step = drawnStep(query[WIDTH_FIELD]);
  const served = step === null || picture.type === "image/svg+xml" ? picture : await drawnCopy(`catalogue/${sha256}`, picture, step, "shape");

  return new Response(served.bytes as Uint8Array<ArrayBuffer>, { headers: { "content-type": served.type, ...PICTURE_HEADERS } });
}
