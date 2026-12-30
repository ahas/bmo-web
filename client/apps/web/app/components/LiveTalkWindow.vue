<template>
  <!-- The small window of a live talk whose screen is not standing (docs/web.md, 「Live talk」): dragged by any part of
       it, or moved with the arrow keys. It stands in the page's body over sheets and drawers, as the message island
       does, and is marked so a press on it is outside none of them. -->
  <Teleport to="body">
    <div aria-live="off" data-over-layers>
      <span ref="headClear" aria-hidden="true" class="pointer-events-none invisible fixed h-(--ui-header-height) w-0" />
      <span ref="footClear" aria-hidden="true" class="pointer-events-none invisible fixed h-(--bmo-safe-bottom) w-0" />
      <div
        ref="box"
        role="group"
        tabindex="0"
        data-talk-window
        :aria-label="$t('room.action.live_talk')"
        class="pointer-events-auto fixed z-(--bmo-layer-pip) w-72 max-w-[calc(100vw-2rem)] touch-none rounded-2xl"
        :class="[dragging ? 'cursor-grabbing' : 'cursor-grab', at === null ? 'invisible' : '']"
        :style="at === null ? undefined : { left: `${at.left}px`, top: `${at.top}px` }"
        @pointerdown="grab"
        @click.capture="swallow"
        @keydown="press"
      >
        <PipFrame class="gap-1 py-2 ps-3 pe-2 text-default">
          <UIcon :name="face.icon" class="size-5 shrink-0 text-primary" :class="face.moves" aria-hidden="true" />
          <div class="ms-1 min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ props.talk.name }}</p>
            <p role="status" class="truncate text-sm text-muted">{{ face.words }}</p>
          </div>
          <UTooltip v-if="own !== undefined" :text="muteWords">
            <UButton :icon="own.muted ? 'i-material-symbols-mic-off' : 'i-material-symbols-mic'" :color="own.muted ? 'error' : 'neutral'" variant="ghost" :aria-label="muteWords" @click="toggleMute" />
          </UTooltip>
          <UTooltip :text="$t('room.action.talk_open')">
            <UButton icon="i-material-symbols-open-in-full" color="neutral" variant="ghost" :aria-label="$t('room.action.talk_open')" @click="back" />
          </UTooltip>
          <UTooltip :text="endWords">
            <UButton icon="i-material-symbols-call-end" color="error" variant="ghost" :aria-label="endWords" @click="props.desk.end()" />
          </UTooltip>
        </PipFrame>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { windowFace } from "~/domain/talk-window";
import { useTalkWindowPlace } from "~/domain/talk-window-place";

import type { Talk, TalkDesk } from "~/domain/talk-desk";

const props = defineProps<{ talk: Talk; desk: TalkDesk }>();
const { t } = useI18n();
const router = useRouter();

const box = useTemplateRef<HTMLElement>("box");
const headClear = useTemplateRef<HTMLElement>("headClear");
const footClear = useTemplateRef<HTMLElement>("footClear");
const { at, grab, swallow, dragging, press } = useTalkWindowPlace({ window: () => box.value, headClear: () => headClear.value, footClear: () => footClear.value });

const face = computed(() => windowFace(t, props.talk));
const own = computed(() => {
  const state = props.talk.kind === "group" ? props.talk.engine : null;

  return state?.talk?.seats.find((seat) => seat.seat === state.seat);
});
const muteWords = computed(() => t(own.value?.muted ? "room.action.talk_unmute" : "room.action.talk_mute"));
const endWords = computed(() => t(props.talk.kind === "group" ? "room.action.talk_leave" : "room.action.live_stop"));

function toggleMute(): void {
  if (own.value !== undefined) props.desk.acts("group")?.change(own.value.seat, { muted: !own.value.muted });
}

function back(): void {
  props.desk.setFull(true);
  void router.push(props.talk.returnTo);
}
</script>
