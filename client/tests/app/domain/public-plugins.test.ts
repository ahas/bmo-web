import { expect, test } from "bun:test";

import { publicQuery, reportAddress, repositoryKey, repositoryName } from "../../../apps/web/app/domain/public-plugins";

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
