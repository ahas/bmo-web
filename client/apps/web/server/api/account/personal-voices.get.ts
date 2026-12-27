import { signedInUser } from "../../utils/accounts";
import { personalVoices } from "../../utils/personal-voices";

import type { PersonalVoices } from "#shared/personal-voices";

// The signed-in reader's own voices (docs/web.md, 「Settings」, the voice section).
export default defineEventHandler(async (event): Promise<PersonalVoices> => await personalVoices(await signedInUser(event)));
