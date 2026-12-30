import { orgAgentsFailure } from "../../utils/organisation-supply";
import { ownMaintainer } from "../../utils/own-agents";

import type { OwnMaintainer } from "#shared/own-agents";

// The signed-in reader's own maintainer switch (docs/web.md, 「Settings」, the own-agents section).
export default defineEventHandler(async (event): Promise<OwnMaintainer> => {
  try {
    return await ownMaintainer(await signedInUser(event));
  } catch (error) {
    throw orgAgentsFailure(error);
  }
});
