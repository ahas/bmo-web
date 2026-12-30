// What the share and listing dialog of the marketplace sends (docs/web.md, 「App catalogue」): only what the publisher
// changed, since a listing item once sent no longer follows the plugin's manifest.

import { sharedWith } from "#shared/app-catalogue";

import type { Catalogue, CatalogueApp, CatalogueCategory, CatalogueLinks, CatalogueListingEdit, CataloguePicture, CataloguePictureEdit, CatalogueTarget, PictureType, ShareScope } from "#shared/app-catalogue";

export const LINK_KEYS: readonly (keyof CatalogueLinks)[] = ["documentation", "support", "website", "privacy"];

/** What a picture is chosen as, which sets how many bytes it may hold. */
export type PictureUse = "icon" | "introduction";

/** The limits of a plugin's pictures, the same on every installation (bmo-pocket's `docs/publishing.md`). */
export const PICTURES_MOST = 8;
export const PICTURE_SIDE_MOST = 4096;
/** What a file chooser offers for a picture. */
export const PICTURE_ACCEPT = ".png,.jpg,.jpeg,.svg";
// The new bytes one listing edit carries, all its pictures together.
const PICTURE_BYTES_MOST = 8 * 1024 * 1024;
const BYTES_MOST: Readonly<Record<PictureUse, { raster: number; vector: number }>> = {
  icon: { raster: 512 * 1024, vector: 64 * 1024 },
  introduction: { raster: 2 * 1024 * 1024, vector: 512 * 1024 }
};
const EXTENSION_TYPES: Readonly<Record<string, PictureType>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml" };

/** A picture as the dialog holds it: one the listing keeps, by its hash, or one just chosen, with its bytes in base64.
 * `key` tells it from every other one in the form. */
export interface FormPicture {
  key: string;
  type: PictureType;
  sha256: string | null;
  data: string | null;
  // The bytes of a chosen one, 0 for a kept one, which an edit does not carry.
  bytes: number;
}

/** The type a file's name says it is; none for any other file. */
export function pictureTypeOfName(name: string): PictureType | null {
  return EXTENSION_TYPES[name.split(".").pop()?.toLowerCase() ?? ""] ?? null;
}

/** The pack's key for why a file cannot be chosen, beside `count` introduction pictures and `bytes` new bytes already
 * held; null where it can. */
export function pictureFault(file: { name: string; size: number }, use: PictureUse, held: { count: number; bytes: number }): string | null {
  const type = pictureTypeOfName(file.name);

  if (type === null) return "app_catalogue.error.picture_unreadable";
  if (use === "introduction" && held.count >= PICTURES_MOST) return "app_catalogue.error.picture_too_many";

  const most = BYTES_MOST[use][type === "image/svg+xml" ? "vector" : "raster"];

  return file.size > most || held.bytes + file.size > PICTURE_BYTES_MOST ? "app_catalogue.error.picture_too_large" : null;
}

/** The new bytes a form's pictures carry. */
export function chosenBytes(pictures: readonly (FormPicture | null)[]): number {
  return pictures.reduce((total, one) => total + (one?.bytes ?? 0), 0);
}

function keptPicture(picture: CataloguePicture, place: number): FormPicture {
  return { key: `${place}:${picture.sha256}`, type: picture.type, sha256: picture.sha256, data: null, bytes: 0 };
}

function pictureEdit(picture: FormPicture): CataloguePictureEdit {
  return picture.data === null ? { sha256: picture.sha256! } : { data: picture.data };
}

/** A form with each picture as its key alone, which is what tells one form from another. */
export function formSaid(form: ListingForm): unknown {
  return { ...form, iconPicture: form.iconPicture?.key ?? null, pictures: form.pictures.map((one) => one.key) };
}

/** A listing as the dialog's fields hold it, in one language. */
export interface ListingForm {
  title: string;
  description: string;
  details: string;
  category: CatalogueCategory | "other";
  // The SVG's text, empty for none; an icon the screen draws by name stays unless an SVG replaces or removes it.
  svg: string;
  iconName: string | null;
  // A PNG or JPEG icon, which stands where no SVG does.
  iconPicture: FormPicture | null;
  // The introduction pictures, in order.
  pictures: FormPicture[];
  links: Record<keyof CatalogueLinks, string>;
}

/** The fields a plugin's listing opens with, in the language its texts are edited in; blank for a new one. */
export function listingForm(app: CatalogueApp | null, language: string): ListingForm {
  const listing = app?.listing;

  return {
    title: app === null ? "" : (app.titles[language] ?? app.title),
    description: app === null ? "" : (app.descriptions[language] ?? app.description),
    details: listing?.details[language] ?? "",
    category: listing?.category ?? "other",
    svg: listing?.icon?.svg ?? "",
    iconName: listing?.icon?.name ?? null,
    iconPicture: listing?.icon?.picture ? keptPicture(listing.icon.picture, 0) : null,
    pictures: (listing?.pictures ?? []).map(keptPicture),
    links: Object.fromEntries(LINK_KEYS.map((key) => [key, listing?.links[key] ?? ""])) as Record<keyof CatalogueLinks, string>
  };
}

/** The links a form holds that are not `https` addresses. */
export function badLinks(form: ListingForm): (keyof CatalogueLinks)[] {
  return LINK_KEYS.filter((key) => {
    const url = form.links[key].trim();

    return url !== "" && URL.parse(url)?.protocol !== "https:";
  });
}

/** What changed from what the form opened with, or null where nothing did. A title or a description emptied is left
 * as it stands, details emptied are taken away, and the links go whole. */
export function listingEdit(opened: ListingForm, form: ListingForm, language: string): CatalogueListingEdit | null {
  const edit: CatalogueListingEdit = {};
  const title = form.title.trim();
  const description = form.description.trim();

  if (title !== "" && title !== opened.title) edit.title = title;
  if (description !== "" && description !== opened.description) edit.description = description;
  if (form.details.trim() !== opened.details.trim()) edit.details = form.details.trim() === "" ? null : form.details;
  if (form.category !== opened.category) edit.category = form.category === "other" ? null : form.category;

  if (form.svg !== opened.svg || form.iconName !== opened.iconName || form.iconPicture?.key !== opened.iconPicture?.key) {
    edit.icon = form.svg !== "" ? { svg: form.svg } : form.iconPicture !== null ? { picture: pictureEdit(form.iconPicture) } : form.iconName !== null ? { name: form.iconName } : null;
  }

  if (form.pictures.map((one) => one.key).join() !== opened.pictures.map((one) => one.key).join()) edit.pictures = form.pictures.map(pictureEdit);

  if (LINK_KEYS.some((key) => form.links[key].trim() !== opened.links[key])) {
    edit.links = Object.fromEntries(LINK_KEYS.flatMap((key) => (form.links[key].trim() === "" ? [] : [[key, form.links[key].trim()]])));
  }

  return Object.keys(edit).length === 0 ? null : { language, ...edit };
}

/** The targets a share sends: the scopes ticked that the organisation still allows, and every person, group and unit
 * the plugin is already shared with, which the dialog does not show. */
export function shareTargets(ticked: readonly ShareScope[], ceiling: readonly ShareScope[], held: readonly CatalogueTarget[]): CatalogueTarget[] {
  const named = held.filter((target) => !("team" in target || "heads" in target || "company" in target));

  return [...ticked.filter((scope) => ceiling.includes(scope)).map((scope) => ({ [scope]: true }) as CatalogueTarget), ...named];
}

/** The scopes a new version's form opens with: what the plugin is shared with, else the team and the heads. */
export function openedScopes(app: CatalogueApp | null, ceiling: readonly ShareScope[]): ShareScope[] {
  return ceiling.filter((scope) => (app === null ? scope === "team" || scope === "heads" : sharedWith(app, scope)));
}

/** The reader's own plugin of a name, which sharing under that name adds a version to. */
export function ownPlugin(catalogue: Pick<Catalogue, "apps" | "me">, name: string): CatalogueApp | null {
  return catalogue.apps.find((app) => app.id === `${catalogue.me}-${name}`) ?? null;
}

/** Whether the reader may share a new version of a plugin: their own, shared from their own items. One whose sharing
 * ended is shared again by it. */
export function mayShareAnew(catalogue: Pick<Catalogue, "me">, app: CatalogueApp): boolean {
  return app.id === `${catalogue.me}-${app.name}` && !app.builtIn && app.origin === null && app.registryOrigin === null;
}
