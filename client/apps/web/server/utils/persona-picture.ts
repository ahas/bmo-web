// A chosen persona's picture, read off the agency and set as the supervisor's profile photo where its owner asks
// (docs/web.md, 「Profile photos」). The photo is a copy of its own, so a persona taken off leaves it standing.

import sharp from "sharp";

import { PICTURE_TYPES } from "#shared/app-catalogue";
import { wording } from "#shared/wording";

import { setOwnBmoPicture } from "./account-service";
import { standOwnBmos } from "./bmo-profile";
import { bmoFailure } from "./bmo-routes";
import { fail } from "./fail";
import { callerOf } from "./organization";
import { ownerHeaders } from "./owner-key";
import { setAgentPicture } from "./pictures";
import { unitBytes } from "./units";

import type { PictureBytes } from "./account-service";
import type { SignedIn } from "./accounts";

// The side of the square the photo is drawn at, and the most an SVG is rendered at to fill it.
const SIDE = 512;
const DENSITY_MOST = 2400;

/** The picture of a persona the supervisor's owner holds, as the agency answers it. */
export async function personaPicture(signed: SignedIn, name: string, item: string): Promise<PictureBytes> {
  const path = `/supervisors/${encodeURIComponent(name)}/choices/persona-picture?item=${encodeURIComponent(item)}`;
  const answer = await unitBytes("AGENCY", path, { headers: ownerHeaders(signed) });
  const type = PICTURE_TYPES.find((one) => one === answer.headers.get("content-type"));

  if (!answer.ok || type === undefined) throw fail(answer.status === 404 ? 404 : 502, wording("app_catalogue.error.picture_unread"));

  return { bytes: new Uint8Array(await answer.arrayBuffer()), type };
}

// An SVG is rendered at the density that fills the square, so a small drawing does not arrive blurred.
async function squarePng(picture: PictureBytes): Promise<PictureBytes> {
  let density: number | undefined;

  if (picture.type === "image/svg+xml") {
    const { width = SIDE, height = SIDE, density: stated = 72 } = await sharp(picture.bytes)
      .metadata()
      .catch(() => {
        throw fail(400, wording("picture.error.not_a_picture"));
      });

    density = Math.max(1, Math.min(DENSITY_MOST, Math.ceil((stated * SIDE) / Math.max(width, height))));
  }

  const bytes = await sharp(picture.bytes, density === undefined ? {} : { density })
    .rotate()
    .resize(SIDE, SIDE, { fit: "contain", background: "#ffffff" })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer()
    .catch(() => {
      throw fail(400, wording("picture.error.not_a_picture"));
    });

  return { bytes: new Uint8Array(bytes), type: "image/png" };
}

/** A persona's picture set as the supervisor's photo: the reader's own BMO's in their BMO profile, another person's
 * BMO's by nobody, and any other supervisor's on the receiver, which judges who may set it. */
export async function wearPersonaPicture(signed: SignedIn, name: string, item: string): Promise<void> {
  const own = signed.id !== null && name === `u${signed.id}`;

  if (!own && /^u\d+$/.test(name)) throw fail(403, wording("picture.error.forbidden"));

  const picture = await squarePng(await personaPicture(signed, name, item));

  if (!own) {
    await setAgentPicture(signed, name, picture);

    return;
  }

  try {
    await setOwnBmoPicture(signed.id!, picture, callerOf(signed));
    standOwnBmos([signed.id!]);
  } catch (error) {
    throw bmoFailure(error);
  }
}
