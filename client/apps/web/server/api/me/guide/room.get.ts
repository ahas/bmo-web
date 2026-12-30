import { privateRoomsOf } from "../../../utils/room-privacy";

// The room the start guide's last step opens (docs/web.md, 「The start guide」): the private room of the signed-in
// reader's own BMO, or, for an administrator with none, the first room the default answerer speaks in.
// None where neither stands.
export default defineEventHandler(async (event): Promise<{ room: number | null }> => {
  const signed = await signedInUser(event);

  if (signed.id === null) return { room: null };

  const roomsOf = async (supervisor: string): Promise<number[]> =>
    (await receiverCall(receiver().GET("/supervisors/{supervisorName}/rooms", { params: { path: { supervisorName: supervisor } } }))).items.map((one) => one.id);
  const own = await ownBmoOf(signed.id).catch(() => null);

  if (own !== null) {
    const [rooms, privateRooms] = await Promise.all([roomsOf(own.name), privateRoomsOf(signed.id)]);

    return { room: rooms.find((room) => privateRooms.includes(room)) ?? null };
  }

  if (!signed.administrator) return { room: null };

  const answerer = (await receiverCall(receiver().GET("/default-answerer"))).supervisor;

  return { room: answerer === null || answerer === undefined ? null : ((await roomsOf(answerer))[0] ?? null) };
});
