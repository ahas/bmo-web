import { wording } from "#shared/wording";

import { fail } from "../../../../utils/fail";
import { waitingVoice } from "../../../../utils/live-talk";
import { requireWritableRoom } from "../../../../utils/room-reach";
import { SPEECH_SLOT } from "../../../../utils/slots";
import { unitBytes } from "../../../../utils/units";

// One of the waiting sounds the list beside this names.
export default defineEventHandler(async (event): Promise<Response> => {
  await requireUserSession(event);

  const chatId = requireChatId(event);

  await requireWritableRoom(event, chatId);
  const voice = await waitingVoice(chatId, await signedInUser(event));
  const name = getRouterParam(event, "name", { decode: true }) ?? "";

  // A dot segment would ask the engine for another of its paths.
  if (voice === null || name === "" || name === "." || name === "..") throw fail(404, wording("common.error.bad_action"));

  return await unitBytes(SPEECH_SLOT, `/voices/${encodeURIComponent(voice)}/waiting-sounds/${encodeURIComponent(name)}`);
});
