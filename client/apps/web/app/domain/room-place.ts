import { asksEmbedded } from "./room-embed";

// Which plain room address is asked where its room stands, before the room's page draws (docs/web.md,
// 「A room a unit holds」).

export interface RoomAsking {
  /** The path being left, null on the page's first entry. */
  from: string | null;
  /** Whether the window stands in a frame. */
  framed: boolean;
  /** The rooms of the list already read, none of which a unit holds. */
  listed: readonly { chatId: number }[];
}

/** The room to ask the place of, or null where the address opens as it stands. */
export function roomToAsk(to: { path: string; query: Record<string, unknown> }, { from, framed, listed }: RoomAsking): number | null {
  const id = /^\/rooms\/(-?\d+)$/.exec(to.path)?.[1];

  if (id === undefined || framed || asksEmbedded(to.query.embed) || from === to.path) return null;

  const chatId = Number(id);

  return listed.some((room) => room.chatId === chatId) ? null : chatId;
}
