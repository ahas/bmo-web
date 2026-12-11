import { wording } from "#shared/wording";

import { allowanceBody, changeCreditAllowance, creditAllowanceAt } from "../../../utils/credit-allowance";
import { orgAgentsFailure } from "../../../utils/organisation-supply";

import type { CreditAllowanceView } from "#shared/organisation-supply";

// The platform's monthly credit allowance changed, the administrator's: `allowance`, a whole number of credits,
// `unlimited` or null to follow the default, and `delegation`, `allow`, `lock` or `inherit`, either or both; answered
// with the allowance as it now stands.
export default defineEventHandler(async (event): Promise<CreditAllowanceView> => {
  const signed = await requireAdministrator(event);
  const change = allowanceBody(await readBody<unknown>(event).catch(() => ({})));

  if (change.allowance === undefined && change.delegation === undefined) throw fail(400, wording("organization.error.bad_request"));

  try {
    await changeCreditAllowance("platform", change, signed);

    return await creditAllowanceAt("platform", signed);
  } catch (error) {
    throw orgAgentsFailure(error);
  }
});
