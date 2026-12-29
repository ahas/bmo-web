import type { CataloguePublicPage } from "#shared/app-catalogue";
import { searchPublicPlugins } from "../../../utils/app-catalogue";

// The plugins the public lists name, searched and sorted by the query (docs/web.md, 「App catalogue」).
export default defineEventHandler(async (event): Promise<CataloguePublicPage> => await searchPublicPlugins(await signedInUser(event), getQuery(event)));
