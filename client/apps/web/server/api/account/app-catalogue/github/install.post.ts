import type { CatalogueApp } from "#shared/app-catalogue";
import { installAsked, installGithub } from "../../../../utils/app-catalogue";

// An item of a GitHub repository installed for the signed-in reader, pinned to the commit the store read it at
// (docs/web.md, 「App catalogue」, its repository install).
export default defineEventHandler(async (event): Promise<CatalogueApp> => {
  const { url, commit, language } = installAsked(await readBody(event).catch(() => null));

  return await installGithub(await signedInUser(event), url, { commit, language }, getQuery(event).company);
});
