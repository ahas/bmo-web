import { signedInUser } from "../../../../utils/accounts";
import { voiceSample } from "../../../../utils/personal-voices";

// A short line spoken in a voice, `name` being its name at the voice engine.
export default defineEventHandler(async (event) => await voiceSample(await signedInUser(event), getRouterParam(event, "name")));
