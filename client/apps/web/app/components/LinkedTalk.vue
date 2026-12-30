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
      :lines="[]"
      :invitable="false"
      :link="null"
      @look="choose"
      @leave="session.leave()"
      @change="change"
    />
    <EmptyState v-if="on && look === 'strip'" class="m-auto p-4" :text="$t('room.status.talk_no_lines')" />

    <UCard v-if="!on" class="m-auto w-[calc(100%-2rem)] max-w-md">
      <template #header>
        <h1 class="text-xl font-semibold text-highlighted">{{ $t("room.action.live_talk") }}</h1>
      </template>

      <div class="flex flex-col gap-4">
        <p v-if="sat" role="status">{{ $t("room.message.talk_left") }}</p>
        <slot :state="state" :join="join" />
      </div>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import { useIsland } from "bmo-ui/app/domain/island";

import { useGroupTalk } from "~/domain/group-talk-room";
import { useTalkLook } from "~/domain/group-talk-view";

import type { GroupTalkState, SeatChange, Seating, SeatRoad } from "~/domain/group-talk-room";
import type { AvatarIndex } from "~/domain/avatars";

const props = defineProps<{ road: SeatRoad }>();
defineSlots<{ default(props: { state: GroupTalkState; join: (seating: () => Promise<Seating>) => Promise<void> }): unknown }>();

const { t } = useI18n();
const { user } = useUserSession();
const island = useIsland(t);

const { state, session } = useGroupTalk(null, props.road, t);
const { look, choose } = useTalkLook(() => user.value?.id ?? null);

const on = computed(() => state.value.stage !== "off" && state.value.stage !== "joining");
// The talk is the page: there is nowhere to shrink it to.
const standing = computed({ get: () => on.value, set: () => {} });
// Seats wear their letters: a link gives no one's photo.
const avatars: AvatarIndex = new Map();
const faces = new Map<number, number>();

const sat = ref(false);
watch(on, (stands) => (sat.value ||= stands));

useHead({ title: () => t("room.action.live_talk") });

const join = (seating: () => Promise<Seating>) => session.join(seating);

async function change(seat: number, next: SeatChange): Promise<void> {
  try {
    await session.change(seat, next);
  } catch (failed) {
    void island.fail(failed, t("room.error.talk_change"));
  }
}
</script>
