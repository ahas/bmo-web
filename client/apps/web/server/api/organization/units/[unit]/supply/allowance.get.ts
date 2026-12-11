import { creditAllowanceAt } from "../../../../../utils/credit-allowance";
import { unitNumber } from "../../../../../utils/organization";
import { orgAgentsFailure } from "../../../../../utils/organisation-supply";

import type { CreditAllowanceView } from "#shared/organisation-supply";

// A unit's monthly credit allowance as the reader stands to it (docs/web.md, 「System and organisation」, the policy tab).
export default defineEventHandler(async (event): Promise<CreditAllowanceView> => {
  const unit = unitNumber(getRouterParam(event, "unit"));

  try {
    return await creditAllowanceAt(`unit:${unit}`, await signedInUser(event));
  } catch (error) {
    throw orgAgentsFailure(error);
  }
});
