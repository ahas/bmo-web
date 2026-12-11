import { fail } from "../../../../utils/fail";
import { organizationFailure } from "../../../../utils/organization";
import { personMachineRows } from "../../../../utils/person-machines";
import { rosterPersonAsked } from "../../../../utils/roster";

import { wording } from "#shared/wording";

import type { PersonMachineRow } from "#shared/person-machine";

// A person's machines, read-only (docs/web.md, 「System and organisation」, the people tab): their connected machine and
// agency's records of their nodes, each kept where the reader holds `admin` on it, which is the platform administrator
// and the heads above the person. A person outside the reader's reach is answered as if nothing stood there.
export default defineEventHandler(async (event): Promise<PersonMachineRow[]> => {
  const { signed, person } = await rosterPersonAsked(event);

  if (signed.id === null) throw fail(404, wording("people.error.not_found"));

  try {
    return await personMachineRows(person.user, signed.id);
  } catch (error) {
    throw organizationFailure(error);
  }
});
