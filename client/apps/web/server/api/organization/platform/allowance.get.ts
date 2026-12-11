import { creditAllowanceAt } from "../../../utils/credit-allowance";
import { orgAgentsFailure } from "../../../utils/organisation-supply";

import type { CreditAllowanceView } from "#shared/organisation-supply";

// The platform's monthly credit allowance, the administrator's (docs/web.md, 「System and organisation」, the policy
// tab with the platform chosen).
export default defineEventHandler(async (event): Promise<CreditAllowanceView> => {
  const signed = await requireAdministrator(event);

  try {
    return await creditAllowanceAt("platform", signed);
  } catch (error) {
    throw orgAgentsFailure(error);
  }
});
