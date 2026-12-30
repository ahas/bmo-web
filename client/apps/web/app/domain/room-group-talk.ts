import { useIsland } from "bmo-ui/app/domain/island";

import { useSignedUser } from "./access";
import { copyText } from "./copy";
import { acceptedTalk, memberRoad, openedTalk, runningTalk, useGroupTalk } from "./group-talk-room";
import { useTalkLook } from "./group-talk-view";
import { appUrl } from "./urls";

import type { Seating } from "./group-talk-room";
import type { RoomMentionable, RoomSessionActs } from "#shared/room-shapes";
import type { ExactMessageId } from "#shared/types";
import type { Translate } from "#shared/wording";

// The room screen's side of a talk of several (docs/web.md, 「The talk of several」): sitting in it from the room, its
// invitation and participation link, and what its screen is drawn from.

export interface RoomTalkDeps {
  chatId: number;
  t: Translate;
  // What the room offers the reader, and reads it again.
  acts: () => RoomSessionActs | null | undefined;
  refresh: () => unknown;
}

export function useRoomGroupTalk({ chatId, t, acts, refresh }: RoomTalkDeps) {
  const { state, session } = useGroupTalk(chatId, memberRoad(chatId), t);
  const me = useSignedUser();
  const { look, choose } = useTalkLook(() => me.value);
  const island = useIsland(t);

  const on = computed(() => state.value.stage !== "off");
  const full = ref(false);
  const link = ref<{ linkId: number; url: string } | null>(null);
  const people = ref<RoomMentionable["people"]>([]);

  const talkId = computed(() => acts()?.group?.talkId ?? null);
  // Whether the room's live talk is one of several.
  const several = computed(() => on.value || talkId.value !== null || acts()?.group?.opens === true);
  const others = computed(() => people.value.some((person) => person.account !== String(me.value)));
  // Whether pressing the room's live talk button would open a talk and invite into it.
  const inviting = computed(() => several.value && others.value && !on.value && talkId.value === null);
  const faces = computed(
    () => new Map(people.value.flatMap((person) => (person.account === null || person.face === null ? [] : [[Number(person.account), person.face] as const])))
  );

  async function readPeople(): Promise<void> {
    try {
      people.value = (await $fetch<RoomMentionable>(appUrl(`/api/rooms/${chatId}/mentionable`))).people;
    } catch (error) {
      // Seats stand under their letters.
      console.warn("talk of several:", error);
    }
  }

  watch(several, (stands) => stands && void readPeople(), { immediate: import.meta.client });
  watch(on, (stands) => {
    full.value = stands;
    if (!stands) link.value = null;

    void refresh();
  });

  async function sit(seating: () => Promise<Seating>): Promise<void> {
    await session.join(seating);
  }

  async function invite(): Promise<void> {
    try {
      const made = await session.invite();

      if (made.link !== null) link.value = { linkId: made.link.linkId, url: new URL(appUrl(`/talk/${made.link.token}`), location.href).href };

      island.say({ title: t("room.message.talk_invited"), tone: "success" });
    } catch (error) {
      void island.fail(error, t("room.error.talk_invite"));
    }
  }

  /** The room's live talk button: leaves the talk held, joins the one open, else opens one, inviting where the room
   * has other people. */
  async function press(): Promise<void> {
    if (on.value) return session.leave();

    const standing = talkId.value;

    if (standing !== null) return sit(runningTalk(standing));

    await sit(openedTalk(chatId));

    if (on.value && others.value) await invite();
  }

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
    invite,
    enter: () => sit(runningTalk(talkId.value!)),
    accept: (messageId: ExactMessageId) => sit(acceptedTalk(chatId, messageId)),
    leave: () => session.leave(),
    change: async (seat: number, change: Parameters<typeof session.change>[1]) => {
      try {
        await session.change(seat, change);
      } catch (error) {
        void island.fail(error, t("room.error.talk_change"));
      }
    },
    async copyLink() {
      if (link.value !== null && (await copyText(link.value.url))) island.say({ title: t("room.message.talk_link_copied"), tone: "success" });
    },
    async closeLink() {
      const held = link.value;

      if (held === null) return;

      try {
        await session.unlink(held.linkId);
        link.value = null;
        island.say({ title: t("room.message.talk_link_closed"), tone: "success" });
      } catch (error) {
        void island.fail(error, t("room.error.talk_change"));
      }
    }
  };
}
