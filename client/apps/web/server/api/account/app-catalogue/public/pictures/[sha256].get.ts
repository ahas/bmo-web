import { answerCataloguePicture } from "../../../../../utils/catalogue-picture-route";

// A picture of a previewed repository or a public list's icon (docs/web.md, 「App catalogue」).
export default defineEventHandler(async (event) => await answerCataloguePicture(event, null));
