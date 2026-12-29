<template>
  <!-- One sound of a line (RoomSounds), with its own menu. -->
  <UContextMenu :items="menu" :disabled="menu.length === 0">
    <span
      class="flex min-w-0 rounded-sm"
      :class="props.flashed ? 'bg-primary/10 ring-1 ring-primary/40' : ''"
      :data-message="props.sound.key"
      :data-message-id="props.inside ? undefined : (props.sound.messageId ?? undefined)"
      :tabindex="(props.sound.voiceNote === undefined || props.talking) && menu.length > 0 ? 0 : undefined"
      @contextmenu="onContextMenu"
      @pointerdown="held = false"
      @keydown="held = false"
    >
      <!-- Only a sound that kept its recording is pressed. The press area reaches past the words for a finger, and a
           disabled one takes no pointer, so the menu still opens over it. -->
      <button
        v-if="props.sound.voiceNote !== undefined"
        type="button"
        class="relative flex min-w-0 items-center gap-1 rounded-sm transition-colors before:absolute before:-inset-1.5 before:content-[''] enabled:hover:text-default enabled:active:text-highlighted disabled:pointer-events-none"
        :class="props.selecting ? 'pointer-events-none' : ''"
        :aria-label="$t(props.state === null ? 'room.action.sound_play' : 'room.action.sound_stop', { name: spokenAs })"
        :disabled="props.talking"
        @click.stop="play"
      >
        <UIcon :name="icon" class="size-4 shrink-0" :class="{ 'animate-spin': spinning, 'opacity-50': props.talking }" />
        <span :data-sound-name="props.sound.key" class="min-w-0 tabular-nums wrap-anywhere">{{ shown }}</span>
      </button>
      <span v-else class="flex min-w-0 items-center gap-1">
        <UIcon name="i-material-symbols-graphic-eq" class="size-4 shrink-0" aria-hidden="true" />
        <span class="min-w-0 tabular-nums wrap-anywhere">{{ shown }}</span>
      </span>
    </span>
  </UContextMenu>
</template>

<script setup lang="ts">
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
  inside: boolean;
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
