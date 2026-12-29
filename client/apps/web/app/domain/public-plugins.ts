import type { CatalogueSort, CategoryFilter, ContentFilter } from "~/domain/app-catalogue";
import type { CataloguePublicPlugin } from "#shared/app-catalogue";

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
