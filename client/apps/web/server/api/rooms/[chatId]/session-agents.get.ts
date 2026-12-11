import { maySessionAct, sessionSupervisors } from "../../../utils/agent-sessions";
import { receiver, receiverCall, receiverRoute } from "../../../utils/receiver";

import type { RoomSessionActs } from "#shared/types";

// Whether the room is a supervisor's default one-to-one room, and the supervisors answering it whose session the
// reader may hand over or reset (docs/web.md, 「A supervisor's session handed over or reset」): those the room names,
// else the default answerer, by their registration names. Only a default room offers the session; any other room
// offers clearing its record instead. A room the receiver cannot say it of offers neither.
const NONE: RoomSessionActs = { ownRoom: false, agents: [] };

export default defineEventHandler(async (event): Promise<RoomSessionActs> => {
  const signed = await signedInUser(event);
  const chatId = requireChatId(event);

  await requireReadableRoom(event, chatId);

  const own = await receiverRoute<{ supervisor?: string | null }>(`/rooms/${chatId}/own-room`).catch(() => null);

  if (own === null) return NONE;
  if (typeof own.supervisor !== "string") return { ownRoom: false, agents: [] };

  const [answerers, supervisors] = await Promise.all([
    receiverCall(receiver().GET("/rooms/{roomId}/answerers", { params: { path: { roomId: chatId } } })),
    sessionSupervisors()
  ]);
  const named = answerers.items.map((answerer) => answerer.agentName);
  const answering = named.length > 0 ? named : answerers.default === "" ? [] : [answerers.default];
  const allowed = await Promise.all(
    [...new Set(answering)].map(async (name) => {
      const supervisor = supervisors.find((one) => one.name === name);

      return supervisor !== undefined && (await maySessionAct(signed, supervisor.owner)) ? name : null;
    })
  );

  return { ownRoom: true, agents: allowed.filter((name): name is string => name !== null) };
});
