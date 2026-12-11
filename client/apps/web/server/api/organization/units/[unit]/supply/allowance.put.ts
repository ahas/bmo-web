import { wording } from "#shared/wording";

import { allowanceBody, changeCreditAllowance, creditAllowanceAt } from "../../../../../utils/credit-allowance";
import { unitNumber } from "../../../../../utils/organization";
import { orgAgentsFailure } from "../../../../../utils/organisation-supply";

import type { CreditAllowanceView } from "#shared/organisation-supply";

// A unit's monthly credit allowance changed: `allowance`, a whole number of credits, `unlimited` or null to follow
// above, and `delegation`, `allow`, `lock` or `inherit`, either or both; answered with the allowance as it now stands.
export default defineEventHandler(async (event): Promise<CreditAllowanceView> => {
  const unit = unitNumber(getRouterParam(event, "unit"));
  const change = allowanceBody(await readBody<unknown>(event).catch(() => ({})));

  if (change.allowance === undefined && change.delegation === undefined) throw fail(400, wording("organization.error.bad_request"));

  const signed = await signedInUser(event);

  try {
    await changeCreditAllowance(`unit:${unit}`, change, signed);

    return await creditAllowanceAt(`unit:${unit}`, signed);
  } catch (error) {
    throw orgAgentsFailure(error);
  }
});
