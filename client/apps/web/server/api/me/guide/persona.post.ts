import { installAsked } from "../../../utils/app-catalogue";
import { installAsChosen } from "../../../utils/first-supervisor";

import type { CatalogueApp } from "#shared/app-catalogue";

// A marketplace persona's repository installed from the start guide, before any supervisor stands to review it
// (docs/web.md, 「The start guide」), by the administrator alone.
export default defineEventHandler(async (event): Promise<CatalogueApp> => {
  const signed = await requireAdministrator(event);
  const { url, commit, language } = installAsked(await readBody(event).catch(() => null));

  return await installAsChosen(event, signed, url, { commit, language }, getQuery(event).company);
});
