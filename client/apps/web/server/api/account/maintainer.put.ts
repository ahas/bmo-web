import { isRecord } from "#shared/answer-values";
import { wording } from "#shared/wording";

import { orgAgentsFailure } from "../../utils/organisation-supply";
import { setOwnMaintainer } from "../../utils/own-agents";

// The reader's own maintainer switch turned (docs/web.md, 「Settings」, the own-agents section).
export default defineEventHandler(async (event): Promise<null> => {
  const body: unknown = await readBody(event).catch(() => null);

  if (!isRecord(body) || typeof body.on !== "boolean") throw fail(400, wording("organization.error.bad_request"));

  try {
    await setOwnMaintainer(await signedInUser(event), body.on);

    return null;
  } catch (error) {
    throw orgAgentsFailure(error);
  }
});
