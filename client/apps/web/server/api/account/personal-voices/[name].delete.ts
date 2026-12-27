import { signedInUser } from "../../../utils/accounts";
import { removePersonalVoice, voiceParam } from "../../../utils/personal-voices";

// One of the signed-in reader's own voices removed, and every choice of it.
export default defineEventHandler(async (event): Promise<null> => {
  const name = voiceParam(getRouterParam(event, "name"));

  await removePersonalVoice(await signedInUser(event), name);

  return null;
});
