import { localized, pictureAt } from "~/domain/app-catalogue";

import { DRAFT_MOST } from "#shared/guide";

import type { CatalogueSort, CategoryFilter, ContentFilter } from "~/domain/app-catalogue";
import type { CatalogueApp, CataloguePublicPlugin } from "#shared/app-catalogue";

// The public plugin lists as the marketplace shows them (docs/web.md, 「App catalogue」).

/** A repository picked from a public list, which the install dialog opens on: its `<owner>/<name>`, whether the list
 * marks it for adults and the list's report form. */
export interface PublicPick {
  repository: string;
  adult: boolean;
  report: string | null;
}

/** What the public search is narrowed to and the order it stands in. */
export interface PublicView {
  query: string;
  category: CategoryFilter;
  contents: ContentFilter;
  sort: CatalogueSort;
  adult: boolean;
}

/** The query one page of a view is asked by, what narrows nothing left out. */
export function publicQuery(view: PublicView, cursor: string | null): Record<string, string> {
  return {
    sort: view.sort,
    ...(view.query.trim() === "" ? {} : { q: view.query.trim() }),
    ...(view.category === "all" ? {} : { category: view.category }),
    ...(view.contents === "all" ? {} : { contents: view.contents }),
    ...(view.adult ? { adult: "true" } : {}),
    ...(cursor === null ? {} : { cursor })
  };
}

/** A GitHub repository's `<owner>/<name>`, from its address or as it already stands. */
export function repositoryName(repository: string): string {
  return repository.replace(/^https:\/\/github\.com\//, "");
}

/** A repository as two of its spellings are compared, with no regard to case. */
export function repositoryKey(repository: string): string {
  return repositoryName(repository).toLowerCase();
}

/** A list's report form filled with the repository reported. */
export function reportAddress(report: string, repository: string): string {
  const address = new URL(report);

  address.searchParams.set("repository", repository);

  return address.href;
}

/** A plugin's items by kind, as the list counts them. */
export function heldKinds(plugin: CataloguePublicPlugin): { kind: keyof CataloguePublicPlugin["kinds"]; count: number }[] {
  return (Object.entries(plugin.kinds) as [keyof CataloguePublicPlugin["kinds"], number][]).map(([kind, count]) => ({ kind, count }));
}

/** A persona that can be chosen: the name the agency answers it under and its title as shown. */
export interface PersonaPick {
  item: string;
  title: string;
  // The address its plugin's icon is drawn from, none where it has no picture.
  picture: string | null;
}

/** The repositories the reader has installed, as `repositoryKey` spells them. */
export function installedRepositories(apps: readonly CatalogueApp[]): Set<string> {
  return new Set(apps.flatMap((app) => (app.installed === null || app.origin === null ? [] : [repositoryKey(app.origin.repository)])));
}

/** The reader's installed copy of a repository. */
export function installedCopy(apps: readonly CatalogueApp[], repository: string): CatalogueApp | undefined {
  return apps.find((app) => app.installed !== null && app.origin !== null && repositoryKey(app.origin.repository) === repositoryKey(repository));
}

// A plugin's listed icon, which is the picture the agency serves for its personas: an SVG inline, a PNG or JPEG by
// its address.
function iconAddress(app: CatalogueApp): string | null {
  const icon = app.listing.icon;

  if (icon?.svg) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(icon.svg)}`;

  return icon?.picture ? pictureAt(app.id)(icon.picture.sha256) : null;
}

/** The personas of the version installed, which may be older than the newest. */
export function installedPersonas(app: CatalogueApp, locale: string): PersonaPick[] {
  const held = app.versions.find((one) => one.version === app.installed?.version);

  const picture = iconAddress(app);

  return (held?.parts ?? []).flatMap((part) =>
    part.kind !== "persona" || part.piece === null
      ? []
      : [{ item: part.piece, title: (localized(part.titles, locale, app.language).text || part.name).slice(0, DRAFT_MOST.personaTitle), picture }]
  );
}
