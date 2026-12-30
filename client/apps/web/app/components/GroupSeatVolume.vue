<template>
  <!-- The volume row of a seat's menu (docs/web.md, 「The talk of several」). The whole row takes the menu's up and
       down keys and turns its own with left and right; the bar inside is for the pointer and the finger. -->
  <div
    ref="row"
    role="slider"
    tabindex="-1"
    data-reka-collection-item
    class="flex w-full min-w-48 flex-col gap-2 rounded-sm py-1 font-normal"
    :aria-label="$t('room.aria.talk_volume', { name: props.name })"
    aria-valuemin="0"
    :aria-valuemax="MAX_VOLUME"
    :aria-valuenow="props.volume"
    :aria-valuetext="`${props.volume}%`"
    @keydown.left.prevent.stop="turn(-STEP)"
    @keydown.right.prevent.stop="turn(STEP)"
    @focusin="(event) => event.target !== row && row?.focus()"
  >
    <span class="flex min-w-0 justify-between gap-3">
      <span class="truncate font-semibold">{{ props.name }}</span>
      <span class="shrink-0 text-muted tabular-nums">{{ props.volume }}%</span>
    </span>
    <span class="flex py-1" aria-hidden="true">
      <USlider :model-value="props.volume" :min="0" :max="MAX_VOLUME" :step="STEP" tabindex="-1" @update:model-value="(next) => typeof next === 'number' && emit('change', next)" />
    </span>
  </div>
</template>

<script setup lang="ts">
import { MAX_VOLUME } from "~/domain/talk-hearing";

const STEP = 5;

const props = defineProps<{ name: string; volume: number }>();
const emit = defineEmits<{ change: [volume: number] }>();
const row = useTemplateRef<HTMLElement>("row");

function turn(by: number): void {
  emit("change", Math.max(0, Math.min(MAX_VOLUME, props.volume + by)));
}
</script>
