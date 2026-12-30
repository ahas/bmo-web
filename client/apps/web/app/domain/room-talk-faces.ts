import type { GroupTalkState } from "./group-talk-room";
import type { RoomMentionable } from "#shared/room-shapes";

// The faces the seats of a room's talk of several wear (docs/web.md, 「The talk of several」).

export interface RoomTalkFacesDeps {
  me: () => number | null;
  // The room's mention list, which leaves the reader out, and reads it again.
  people: () => RoomMentionable["people"];
  reread: () => unknown;
  // The reader's own face.
  ownFace: () => number | null;
  state: () => GroupTalkState;
}

export function useRoomTalkFaces({ me, people, reread, ownFace, state }: RoomTalkFacesDeps) {
  // The seated accounts the list does not hold, as one string so that one it never holds is read for once.
  const unlisted = computed(() => {
    const reader = me();
    const listed = new Set(people().map((person) => person.account));
    const seated = (state().talk?.seats ?? []).flatMap((seat) =>
      seat.server === undefined && typeof seat.account === "number" && seat.account !== reader && !listed.has(String(seat.account)) ? [seat.account] : []
    );

    return seated.sort((a, b) => a - b).join();
  });

  watch(unlisted, (accounts) => accounts !== "" && void reread());

  return computed(() => {
    const known = new Map(people().flatMap((person) => (person.account === null || person.face === null ? [] : [[Number(person.account), person.face] as const])));
    const reader = me();
    const own = ownFace();

    if (reader !== null && own !== null) known.set(reader, own);

    return known;
  });
}
