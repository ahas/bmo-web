import { appGateOf } from "../../../utils/app-gate";
import { attachedBundles } from "../../../utils/console-manifests";
import { receiverRoute } from "../../../utils/receiver";
import { requireReadableRoom } from "../../../utils/room-reach";
import { readRoomPlace } from "../../../utils/room-place";

import type { ReceiverRoom } from "../../../utils/receiver";

// The console address a room a unit holds stands at for the reader, null for any other room (docs/web.md,
// 「A room a unit holds」).
export default defineEventHandler(async (event): Promise<{ place: string | null }> => {
  await requireUserSession(event);

  const chatId = requireChatId(event);

  await requireReadableRoom(event, chatId);

  const { holder } = await receiverRoute<ReceiverRoom>(`/rooms/${chatId}`);

  if (!holder) return { place: null };

  const signed = await signedInUser(event);

  return { place: await readRoomPlace(signed, holder, chatId, await appGateOf(event, signed).openBundles(attachedBundles())) };
});
