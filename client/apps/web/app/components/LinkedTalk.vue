<template>
  <!-- A talk of several reached from outside its room (docs/web.md, 「The talk of several」): a card to join it by,
       then the talk itself. Like the join page, it stands on no shell. -->
  <div class="relative flex flex-col overflow-y-auto bg-default text-default" :style="{ top: 'var(--bmo-screen-top)', height: 'var(--bmo-screen)' }">
    <RoomGroupStage
      v-if="on"
      v-model:open="standing"
      :look="look"
      :shrinkable="false"
      :title="$t('room.action.live_talk')"
      :state="state"
      :avatars="avatars"
      :faces="faces"
      :lines="lines"
      :invitable="false"
      :link="null"
      @look="choose"
      @leave="end(true)"
      @change="change"
      @hear="hear"
      @deafen="deafen"
      @reopen="reopen"
    />
    <EmptyState v-if="on && look === 'strip' && lines.length === 0" class="m-auto p-4" :text="$t('room.status.talk_no_lines')" />

    <UCard v-if="!on" class="m-auto w-[calc(100%-2rem)] max-w-md">
      <template #header>
        <h1 class="text-xl font-semibold text-highlighted">{{ $t("room.action.live_talk") }}</h1>
      </template>

      <div class="flex flex-col gap-4">
        <slot :state="state" :join="join" :end="() => end(false)" :sat="sat" />
      </div>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import { sayingLines, useTalkLook } from "~/domain/group-talk-view";
import { useTalkAsk } from "~/domain/talk-ask";
import { useTalkScreen } from "~/domain/talk-desk";

import type { GroupTalkState, SeatChange } from "~/domain/group-talk-room";
import type { TalkSeating } from "~/domain/talk-desk";
import type { AvatarIndex } from "~/domain/avatars";
import type { Hearing } from "~/domain/talk-hearing";

// `mine` says whether a standing talk, known by how its seat was asked for, is this page's.
const props = defineProps<{ mine: (seating: TalkSeating) => boolean }>();
// `stopped`: a talk or a join of this page's has ended, so whether it can be joined may have changed.
const emit = defineEmits<{ started: []; stopped: [] }>();
// `sat`: a talk of this page's has stood.
defineSlots<{ default(props: { state: GroupTalkState; join: (seating: TalkSeating) => void; end: () => void; sat: boolean }): unknown }>();

const { t } = useI18n();
const route = useRoute();
const { user } = useUserSession();

// The console holds the talk, which goes on as this page is left.
const { desk, here, standing: atDesk } = useTalkScreen((talk) => talk.kind === "group" && props.mine(talk.seating));
const state = computed<GroupTalkState>(() => {
  const talk = here.value?.kind === "group" ? here.value : null;

  return talk?.engine ?? { stage: talk === null ? "off" : "joining", uneven: false, seat: null, talk: null, speaking: new Set(), words: new Map(), spoken: new Map(), hearing: new Map() };
});
const { look, choose } = useTalkLook(() => user.value?.id ?? null);

// A guest is told its own words alone.
const lines = computed(() => sayingLines(state.value));
const on = computed(() => state.value.stage !== "off" && state.value.stage !== "joining");
// The talk is the page: there is nowhere to shrink it to.
const standing = computed({ get: () => on.value, set: () => {} });
// Seats wear their letters: a link gives no one's photo.
const avatars: AvatarIndex = new Map();
const faces = new Map<number, number>();

const sat = ref(false);
watch(on, (stands) => (sat.value ||= stands));
watch(
  () => state.value.stage,
  (stage) => {
    if (stage === "off") emit("stopped");
  }
);

useHead({ title: () => t("room.action.live_talk") });

const ask = useTalkAsk(t);

// Within the press: the desk asks for the microphone as it starts.
function join(seating: TalkSeating): void {
  if (here.value !== null) return;

  ask(atDesk.value, () => {
    emit("started");
    desk.start({
      kind: "group",
      chatId: null,
      returnTo: route.fullPath,
      name: t("room.action.live_talk"),
      // A member's room shows the talk's lines from here on; `sentAt` counts seconds.
      since: Math.floor(Date.now() / 1000),
      seating
    });
  });
}

// Not chosen where the talk goes on elsewhere and must still stand to be joined there.
function end(chosen: boolean): void {
  if (here.value !== null) desk.end(chosen);
}

function change(seat: number, next: SeatChange): void {
  desk.acts("group")?.change(seat, next);
}

const hear = (seat: number, hearing: Partial<Hearing>): void => desk.acts("group")?.hear(seat, hearing);
const deafen = (on: boolean): void => desk.acts("group")?.deafen(on);
const reopen = (): void => desk.acts("group")?.reopen();
</script>
