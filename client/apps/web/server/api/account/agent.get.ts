import { standingBmoOf } from "../../utils/account-service";
import { ownBmoOf } from "../../utils/axes";
import { bmoFailure } from "../../utils/bmo-routes";
import { callerOf } from "../../utils/organization";

import type { OwnBmoView } from "#shared/bmo-profile";

// The profile standing for the signed-in person's own BMO, whether they may personalise it and whether they have one
// (docs/web.md, 「Settings」, the own-BMO section).
export default defineEventHandler(async (event): Promise<OwnBmoView> => {
  const signed = await signedInUser(event);

  if (signed.id === null) throw bmoFailure(new Error("no user"));

  try {
    const [standing, own] = await Promise.all([standingBmoOf(signed.id, callerOf(signed)), ownBmoOf(signed.id)]);

    return { ...standing, hasBmo: own !== null };
  } catch (error) {
    throw bmoFailure(error);
  }
});
