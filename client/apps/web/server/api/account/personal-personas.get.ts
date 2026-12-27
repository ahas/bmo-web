import { signedInUser } from "../../utils/accounts";
import { personalPersonas } from "../../utils/personal-voices";

import type { PersonalPersonas } from "#shared/personal-voices";

// The personas the signed-in reader's supervisors wear of their own, which a share may carry.
export default defineEventHandler(async (event): Promise<PersonalPersonas> => await personalPersonas(await signedInUser(event)));
