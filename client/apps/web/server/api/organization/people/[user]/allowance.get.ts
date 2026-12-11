import { creditAllowanceAt } from "../../../../utils/credit-allowance";
import { orgAgentsFailure } from "../../../../utils/organisation-supply";
import { rosterPersonAsked } from "../../../../utils/roster";

import type { CreditAllowanceView } from "#shared/organisation-supply";

// A person's monthly credit allowance as the reader stands to it, for a reader who looks through the person (docs/web.md,
// 「System and organisation」, the people tab, the supply pane).
export default defineEventHandler(async (event): Promise<CreditAllowanceView> => {
  const { signed, person } = await rosterPersonAsked(event);

  try {
    return await creditAllowanceAt(`person:${person.user}`, signed);
  } catch (error) {
    throw orgAgentsFailure(error);
  }
});
