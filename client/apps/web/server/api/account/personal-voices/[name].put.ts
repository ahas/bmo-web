import { signedInUser } from "../../../utils/accounts";
import { savePersonalVoice, voiceParam, voiceSaveOf } from "../../../utils/personal-voices";

import type { PersonalVoice } from "#shared/personal-voices";

// One of the signed-in reader's own voices added from a GitHub repository, or changed.
export default defineEventHandler(async (event): Promise<PersonalVoice> => {
  const name = voiceParam(getRouterParam(event, "name"));
  const save = voiceSaveOf(await readBody(event));

  return await savePersonalVoice(await signedInUser(event), name, save);
});
