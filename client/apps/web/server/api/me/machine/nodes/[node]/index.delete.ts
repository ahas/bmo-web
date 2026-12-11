import { fail } from "../../../../../utils/fail";
import { organizationFailure } from "../../../../../utils/organization";
import { ownerKeyOf } from "../../../../../utils/owner-key";
import { disconnectNodeJudged } from "../../../../../utils/person-node";

import { wording } from "#shared/wording";

import type { PersonMachine } from "../../../../../utils/person-node";

// One of the reader's nodes beside the machine their account is bound to taken off their list, from the settings'
// machine section (docs/web.md, 「Settings」, the machine section): agency's record in the reader's name, and the PC
// told to leave where it is the reader's own and nobody else stands on it. The bound machine goes by the route that
// takes it away. The route names no user, so no one reaches another person's machines through it.
export default defineEventHandler(async (event): Promise<PersonMachine> => {
  const key = ownerKeyOf(await signedInUser(event));
  const node = decodeURIComponent(String(getRouterParam(event, "node") ?? "")).trim();

  if (key === null) throw fail(404, wording("machines.error.no_account"));

  try {
    return await disconnectNodeJudged(key, node, event);
  } catch (error) {
    throw organizationFailure(error);
  }
});
