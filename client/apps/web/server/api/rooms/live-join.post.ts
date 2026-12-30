import { wording } from "#shared/wording";

import { signedInUser } from "../../utils/accounts";
import { accountShownName, standRecordIdentity } from "../../utils/console-rooms";
import { talkRoute, type SeatTaken, seatTaken } from "../../utils/group-talks";
import { ownerHeaders } from "../../utils/owner-key";
import { roomReachSettled } from "../../utils/room-reach";

// The signed-in account joining another server's talk by the code its link gave.
export default defineEventHandler(async (event): Promise<SeatTaken & { chatId: number }> => {
  const signed = await signedInUser(event);
  const body = await readBody<{ code?: unknown }>(event);
  const code = typeof body?.code === "string" ? body.code.replace(/\s+/g, "") : "";

  if (code === "") throw fail(400, wording("room.error.invite_code"));
  if (signed.id === null) throw fail(403, wording("room.error.no_account"));

  const name = await accountShownName(signed.id, signed.name);

  await standRecordIdentity(signed.id, name);

  const arrived = await talkRoute<SeatTaken & { roomId: number }>("/live-joins", "POST", { body: { account: signed.id, code, name }, headers: ownerHeaders(signed) });

  await roomReachSettled({ account: signed.id, room: arrived.roomId, left: false });

  return { chatId: arrived.roomId, ...seatTaken(arrived) };
});
