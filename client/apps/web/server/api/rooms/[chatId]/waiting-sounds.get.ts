import { waitingVoice } from "../../../utils/live-talk";
import { SPEECH_SLOT } from "../../../utils/slots";
import { unitFetch } from "../../../utils/units";

// The names of the sounds the talk's voice makes while an answer is thought of (docs/web.md, 「Live talk」).
export default defineEventHandler(async (event): Promise<string[]> => {
  const voice = await waitingVoice(event);

  if (voice === null) return [];

  try {
    return (await unitFetch<{ items: string[] }>(SPEECH_SLOT, `/voices/${encodeURIComponent(voice)}/waiting-sounds`, undefined, { passStatus: [404] })).items;
  } catch (error) {
    // A voice the engine hands out to its account alone has none here.
    if ((error as { statusCode?: number }).statusCode === 404) return [];

    throw error;
  }
});
