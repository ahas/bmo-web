<template>
  <!-- One sound of a live talk as a chip between the letters of a bubble, with its own menu. It stands inside a
       paragraph, so it is spans and a button alone, and its tags leave no space to draw beside the words. -->
  <UContextMenu :items="menu" :disabled="menu.length === 0">
    <span
      class="mx-0.5 inline-flex max-w-full rounded-full align-middle text-sm leading-5"
      :class="props.flashed ? 'bg-primary/10 ring-1 ring-primary/40' : ''"
      :data-message="props.sound.key"
      :tabindex="(props.sound.voiceNote === undefined || props.talking) && menu.length > 0 ? 0 : undefined"
      @contextmenu="onContextMenu"
      @pointerdown="held = false"
      @keydown="held = false"
    >
      <!-- Only a sound that kept its recording is pressed. The press area reaches the height of its text line and no further, and a
           disabled one takes no pointer, so the menu still opens over it. -->
      <button
        v-if="props.sound.voiceNote !== undefined"
        type="button"
        class="relative inline-flex min-w-0 items-center gap-0.5 rounded-full transition-colors before:absolute before:inset-x-0 before:-inset-y-0.5 before:content-[''] disabled:pointer-events-none"
        :class="[chipLook(true), props.selecting ? 'pointer-events-none' : '']"
        :aria-label="$t(props.state === null ? 'room.action.sound_play' : 'room.action.sound_stop', { name: spokenAs })"
        :disabled="props.talking"
        @click.stop="play"
      >
        <UIcon :name="icon" class="size-4 shrink-0" :class="{ 'animate-spin': spinning, 'opacity-50': props.talking }" />
        <span :data-sound-name="props.sound.key" class="min-w-0 truncate tabular-nums">{{ shown }}</span>
      </button>
      <span v-else class="inline-flex min-w-0 items-center gap-0.5 rounded-full px-1 text-dimmed ring-1 ring-current/20 ring-inset">
        <UIcon name="i-material-symbols-graphic-eq" class="size-4 shrink-0" aria-hidden="true" />
        <span class="min-w-0 truncate tabular-nums">{{ shown }}</span>
      </span>
    </span>
  </UContextMenu>
</template>

<script setup lang="ts">
import { chipLook } from "~/domain/chips";
import { soundWords } from "~/domain/live-stage";

import type { ContextMenuItem } from "@nuxt/ui";
import type { FeedItem } from "~/domain/room";
import type { ChipState } from "~/domain/voice-chip-player";

interface Props {
  sound: FeedItem;
  // Stands for the sound's name where the line already says it.
  label?: string;
  // Where its recording stands, while it sounds or is about to.
  state: ChipState | null;
  flashed: boolean;
  talking: boolean;
  selecting: boolean;
  deletable: boolean;
  restorable: boolean;
  restoring: boolean;
}

const props = withDefaults(defineProps<Props>(), { label: undefined });
const emit = defineEmits<{ voice: []; remove: []; restore: [] }>();
const { t } = useI18n();

const shown = computed<string>(() => props.label ?? soundWords(t, props.sound.sounds ?? []));
const spokenAs = computed<string>(() => [soundWords(t, props.sound.sounds ?? []), ...(props.label === undefined ? [] : [props.label])].join(" · "));
const spinning = computed<boolean>(() => props.restoring || props.state === "starting");

const icon = computed<string>(() => {
  if (spinning.value) return "i-material-symbols-progress-activity";

  return props.state === null ? "i-material-symbols-play-arrow" : "i-material-symbols-stop";
});

const menu = computed<ContextMenuItem[]>(() => [
  ...(props.restorable ? [{ label: t("room.action.sound_restore"), icon: "i-material-symbols-undo", disabled: props.restoring, onSelect: () => emit("restore") }] : []),
  ...(props.deletable ? [{ label: t("common.action.delete"), icon: "i-material-symbols-delete-outline", onSelect: () => emit("remove") }] : [])
]);

// Whether the menu has answered the press under way, whose click then plays nothing.
let held = false;

function play(): void {
  if (!held) emit("voice");

  held = false;
}

// A sound's own menu answers in place of the message's round it; a held finger on one with no menu opens neither.
function onContextMenu(event: MouseEvent): void {
  if (menu.value.length > 0) {
    held = true;
    event.stopPropagation();
  } else if (!event.isTrusted) {
    event.preventDefault();
    event.stopPropagation();
  }
}
</script>
