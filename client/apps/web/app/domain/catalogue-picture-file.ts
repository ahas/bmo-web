// A picture file chosen in the share dialog, read and checked in the browser (docs/web.md, 「App catalogue」).

import { PICTURE_SIDE_MOST, pictureFault, pictureTypeOfName } from "~/domain/catalogue-listing";
import { appUrl } from "~/domain/urls";

import type { FormPicture, PictureUse } from "~/domain/catalogue-listing";

let chosen = 0;

/** The address a form's picture is drawn from: a chosen one's own bytes, a kept one's by `keptAt`. */
export function formPictureSource(picture: FormPicture, keptAt: (sha256: string) => string): string {
  return picture.data === null ? appUrl(keptAt(picture.sha256!)) : `data:${picture.type};base64,${picture.data}`;
}

/** A file as a form's picture, or the pack's key for why it cannot be one. */
export async function readPicture(file: File, use: PictureUse, held: { count: number; bytes: number }): Promise<{ picture: FormPicture } | { fault: string }> {
  const fault = pictureFault(file, use, held);

  if (fault !== null) return { fault };

  const type = pictureTypeOfName(file.name)!;

  try {
    const data = await base64Of(file);
    const size = await decoded(`data:${type};base64,${data}`);

    if (size.width > PICTURE_SIDE_MOST || size.height > PICTURE_SIDE_MOST) return { fault: "app_catalogue.error.picture_too_large" };

    return { picture: { key: `new:${++chosen}`, type, sha256: null, data, bytes: file.size } };
  } catch {
    return { fault: "app_catalogue.error.picture_unreadable" };
  }
}

function base64Of(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// The size the browser decodes a picture at, refused where it cannot.
function decoded(address: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("the picture does not decode"));
    image.src = address;
  });
}
