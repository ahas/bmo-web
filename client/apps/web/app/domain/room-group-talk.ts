import { useIsland } from "bmo-ui/app/domain/island";

import { useSignedUser } from "./access";
import { copyText } from "./copy";
import { seatOfLine, useTalkLook } from "./group-talk-view";
import { useRoomTalkFaces } from "./room-talk-faces";
import { appUrl } from "./urls";

import type { GroupTalkState, SeatChange } from "./group-talk-room";
import type { RoomTalkScreen } from "./room-live-talk";
import type { Hearing } from "./talk-hearing";
import type { TalkSeating } from "./talk-desk";
import type { RoomMentionable, RoomSessionActs } from "#shared/room-shapes";
import type { ExactMessageId } from "#shared/types";
import type { Translate } from "#shared/wording";

// The room screen's side of a talk of several (docs/web.md, 「The talk of several」): sitting in it from the room, its
// invitation and participation link, and what its screen is drawn from. The desk holds the talk itself.

const NO_SEAT: GroupTalkState = { stage: "off", uneven: false, road: "websocket", seat: null, talk: null, speaking: new Set(), words: new Map(), spoken: new Map(), hearing: new Map() };

export interface RoomTalkDeps {
  chatId: number;
  screen: RoomTalkScreen;
  t: Translate;
  // What the room offers the reader, and reads it again.
  acts: () => RoomSessionActs | null | undefined;
  refresh: () => unknown;
  ownFace: () => number | null;
}

export function useRoomGroupTalk({ chatId, screen, t, acts, refresh, ownFace }: RoomTalkDeps) {
  const { desk, here, begin } = screen;
  const group = computed(() => (here.value?.kind === "group" ? here.value : null));
  const state = computed<GroupTalkState>(() => group.value?.engine ?? (group.value === null ? NO_SEAT : { ...NO_SEAT, stage: "joining" }));
  const me = useSignedUser();
  const { look, choose } = useTalkLook(() => me.value);
  const island = useIsland(t);

  const on = computed(() => group.value !== null);
  const full = computed({ get: () => group.value?.full === true, set: (next: boolean) => desk.setFull(next) });
  const link = computed(() => group.value?.link ?? null);
  const people = ref<RoomMentionable["people"]>([]);

  const talkId = computed(() => acts()?.group?.talkId ?? null);
  // Whether the room's live talk is one of several.
  const several = computed(() => on.value || talkId.value !== null || acts()?.group?.opens === true);
  const others = computed(() => people.value.some((person) => person.account !== String(me.value)));
  // Whether pressing the room's live talk button would open a talk and invite into it.
  const inviting = computed(() => several.value && others.value && !on.value && talkId.value === null);
  const faces = useRoomTalkFaces({ me: () => me.value, people: () => people.value, reread: () => readPeople(), ownFace, state: () => state.value });

  async function readPeople(): Promise<void> {
    try {
      people.value = (await $fetch<RoomMentionable>(appUrl(`/api/rooms/${chatId}/mentionable`))).people;
    } catch (error) {
      // Seats stand under their letters.
      console.warn("talk of several:", error);
    }
  }

  watch(several, (stands) => stands && void readPeople(), { immediate: import.meta.client });
  watch(on, () => void refresh());

  // A seat already held or being taken is not asked for again.
  function sit(seating: TalkSeating): void {
    if (!on.value) begin({ kind: "group", seating });
  }

  /** The room's live talk button: leaves the talk held here, joins the one open, else opens one, inviting where the
   * room has other people. */
  function press(): void {
    if (here.value !== null) return desk.end(true);

    const standing = talkId.value;

    sit(standing !== null ? { how: "running", talkId: standing } : { how: "open", invite: others.value });
  }

  const leave = (): void => {
    if (on.value) desk.end(true);
  };

  return {
    state,
    on,
    full,
    look,
    choose,
    link,
    faces,
    several,
    inviting,
    talkId,
    press,
    invite: () => desk.acts("group")?.invite(),
    // A line newly standing in the room.
    lineKept(line: Parameters<typeof seatOfLine>[1]) {
      const seat = seatOfLine(state.value.talk?.seats ?? [], line);

      if (seat !== undefined) desk.acts("group")?.lineKept(seat);
    },
    enter: () => sit({ how: "running", talkId: talkId.value! }),
    accept: (messageId: ExactMessageId) => sit({ how: "invite", messageId }),
    leave,
    change: (seat: number, change: SeatChange) => desk.acts("group")?.change(seat, change),
    hear: (seat: number, hearing: Partial<Hearing>) => desk.acts("group")?.hear(seat, hearing),
    deafen: (on: boolean) => desk.acts("group")?.deafen(on),
    reopen: () => desk.acts("group")?.reopen(),
    async copyLink() {
      if (link.value !== null && (await copyText(link.value.url))) island.say({ title: t("room.message.talk_link_copied"), tone: "success" });
    },
    closeLink() {
      if (link.value !== null) desk.acts("group")?.unlink(link.value.linkId);
    }
  };
}
