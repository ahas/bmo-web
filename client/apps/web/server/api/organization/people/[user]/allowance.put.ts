import { wording } from "#shared/wording";

import { allowanceBody, changeCreditAllowance, creditAllowanceAt } from "../../../../utils/credit-allowance";
import { orgAgentsFailure } from "../../../../utils/organisation-supply";
import { rosterPersonAsked } from "../../../../utils/roster";

import type { CreditAllowanceView } from "#shared/organisation-supply";

// A person's monthly credit allowance changed: `allowance`, a whole number of credits, `unlimited` or null to follow
// above, and `delegation`, `allow`, `lock` or `inherit`, either or both; answered with the allowance as it now stands.
export default defineEventHandler(async (event): Promise<CreditAllowanceView> => {
  const change = allowanceBody(await readBody<unknown>(event).catch(() => ({})));

  if (change.allowance === undefined && change.delegation === undefined) throw fail(400, wording("organization.error.bad_request"));

  const { signed, person } = await rosterPersonAsked(event);

  try {
    await changeCreditAllowance(`person:${person.user}`, change, signed);

    return await creditAllowanceAt(`person:${person.user}`, signed);
  } catch (error) {
    throw orgAgentsFailure(error);
  }
});
