import { makeFirstSupervisor } from "../../../utils/first-supervisor";
import { guideViewOf } from "../../../utils/guides";

import type { GuideView } from "#shared/guide";

// The first supervisor made from the start guide's choices (docs/web.md, 「The start guide」), by the administrator
// alone. The answer is the guide as it then stands.
export default defineEventHandler(async (event): Promise<GuideView> => {
  const signed = await requireAdministrator(event);

  await makeFirstSupervisor(event, signed);

  return await guideViewOf(event, signed);
});
