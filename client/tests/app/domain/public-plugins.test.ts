import { expect, test } from "bun:test";

import { installedCopy, installedPersonas, publicQuery, reportAddress, repositoryKey, repositoryName } from "../../../apps/web/app/domain/public-plugins";

import type { CatalogueApp, CataloguePart } from "../../../apps/web/shared/app-catalogue";

// What the public view asks the lists by and how a repository is named to the install and the report form
// (docs/web.md, 「App catalogue」).

test("a search carries only what narrows it", () => {
  const open = { query: " ", category: "all", contents: "all", sort: "popular", adult: false } as const;

  expect(publicQuery(open, null)).toEqual({ sort: "popular" });
  expect(publicQuery({ query: "cat ", category: "other", contents: "persona", sort: "name", adult: true }, "24")).toEqual({ sort: "name", q: "cat", category: "other", contents: "persona", adult: "true", cursor: "24" });
});

test("a repository's address is named as the install takes it, with a ref too, and reported by that name", () => {
  expect(`${repositoryName("https://github.com/Owner/Plugin")}@feature/a`).toBe("Owner/Plugin@feature/a");
  expect(repositoryKey("https://github.com/Owner/Plugin")).toBe(repositoryKey("owner/plugin"));
  expect(reportAddress("https://lists.invalid/issues/new?template=report.yml", "owner/plugin")).toBe("https://lists.invalid/issues/new?template=report.yml&repository=owner%2Fplugin");
});

const part = (kind: CataloguePart["kind"], name: string, piece: string | null): CataloguePart => ({ kind, name, titles: {}, piece }) as Partial<CataloguePart> as CataloguePart;
const app = (installed: string | null): CatalogueApp =>
  ({
    language: null,
    listing: { icon: null },
    origin: { repository: "https://github.com/Owner/Voices" },
    installed: installed === null ? null : { version: installed, how: "self" },
    parts: [part("persona", "newest", "new-1")],
    versions: [
      { version: "1", parts: [part("persona", "calm", "voices/persona/calm"), part("skill", "notes", null), part("persona", "bright", "voices/persona/bright"), part("persona", "unnamed", null)] },
      { version: "2", parts: [part("persona", "newest", "new-1")] }
    ]
  }) as Partial<CatalogueApp> as CatalogueApp;

test("the personas offered are those of the version installed, not of the newest", () => {
  expect(installedPersonas(app("1"), "en")).toEqual([
    { item: "voices/persona/calm", title: "calm", picture: null },
    { item: "voices/persona/bright", title: "bright", picture: null }
  ]);
  expect(installedPersonas(app(null), "en")).toEqual([]);
});

test("only an installed copy of the repository stands in for installing it", () => {
  expect(installedCopy([app("1")], "owner/voices")).toBeDefined();
  expect(installedCopy([app(null)], "owner/voices")).toBeUndefined();
});
