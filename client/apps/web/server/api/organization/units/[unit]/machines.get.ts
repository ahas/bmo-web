import { isError } from "h3";

import { fail } from "../../../../utils/fail";
import { organizationFailure, unitNumber } from "../../../../utils/organization";
import { unitMachineRows } from "../../../../utils/person-machines";
import { unitPeople } from "../../../../utils/unit-people";

import { wording } from "#shared/wording";

import type { UnitMachineRow } from "#shared/person-machine";
import type { UnitPerson } from "#shared/unit-people";

// The machines of the people standing in a unit or under it, read-only (docs/web.md, 「System and organisation」, the
// organisation nodes): the people the account service lets the reader read in the unit's subtree, each person's machines
// kept where the reader holds `admin` on the node. A reader the subtree is refused to is answered as if nothing stood there.
export default defineEventHandler(async (event): Promise<UnitMachineRow[]> => {
  const unit = unitNumber(getRouterParam(event, "unit"));
  const signed = await signedInUser(event);

  if (signed.id === null) throw fail(404, wording("people.error.not_found"));

  let people: UnitPerson[];

  try {
    people = await unitPeople(unit, signed);
  } catch (error) {
    const status = isError(error) ? error.statusCode : 0;

    throw status === 403 || status === 404 ? fail(404, wording("people.error.not_found")) : error;
  }

  try {
    return await unitMachineRows(people, signed.id);
  } catch (error) {
    throw organizationFailure(error);
  }
});
