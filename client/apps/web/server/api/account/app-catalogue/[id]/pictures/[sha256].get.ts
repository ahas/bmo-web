import { catalogueParam } from "../../../../../utils/app-catalogue";
import { answerCataloguePicture } from "../../../../../utils/catalogue-picture-route";

// One picture of a shared plugin, for a reader who sees it (docs/web.md, 「App catalogue」).
export default defineEventHandler(async (event) => await answerCataloguePicture(event, catalogueParam(getRouterParam(event, "id"))));
