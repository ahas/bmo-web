<template>
  <!-- The sounds of a live talk that are no speech, one faint run of words that wraps only where its width runs out:
       between the rows, or inside a bubble where they were heard between its sentences (docs/web.md, 「Live talk」). -->
  <div
    ref="root"
    data-sounds
    class="flex flex-wrap justify-center gap-3 text-sm leading-(--chat-meta-line) text-muted"
    :class="props.inside ? 'py-1' : 'px-(--chat-choose-room) py-[calc(var(--chat-message-gap)/4)]'"
    @touchstart.passive="onTouchStart"
  >
    <UContextMenu v-for="sound in props.sounds" :key="sound.key" :items="menuOf(sound)" :disabled="!deletable(sound)">
      <span
        class="flex min-w-0 rounded-sm"
        :class="props.flashed === sound.key ? 'bg-primary/10 ring-1 ring-primary/40' : ''"
        :data-message="sound.key"
        :data-message-id="props.inside ? undefined : (sound.messageId ?? undefined)"
        :tabindex="sound.voiceNote === undefined && deletable(sound) ? 0 : undefined"
        @contextmenu="onContextMenu($event, sound)"
        @pointerdown="held = false"
        @keydown="held = false"
      >
        <!-- Only a sound that kept its recording is pressed. The press area reaches past the words for a finger. -->
        <button
          v-if="sound.voiceNote !== undefined"
          type="button"
          class="relative flex min-w-0 items-center gap-1 rounded-sm transition-colors before:absolute before:-inset-1.5 before:content-[''] enabled:hover:text-default enabled:active:text-highlighted"
          :class="props.selecting ? 'pointer-events-none' : ''"
          :aria-label="$t(stateOf(sound) === null ? 'room.action.sound_play' : 'room.action.sound_stop', { name: nameOf(sound) })"
          :disabled="props.talking"
          @click.stop="play(sound)"
        >
          <UIcon :name="iconOf(sound)" class="size-4 shrink-0" :class="{ 'animate-spin': stateOf(sound) === 'starting', 'opacity-50': props.talking }" />
          <span :data-sound-name="sound.key" class="min-w-0 wrap-anywhere">{{ nameOf(sound) }}</span>
        </button>
        <span v-else class="flex min-w-0 items-center gap-1">
          <UIcon name="i-material-symbols-graphic-eq" class="size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 wrap-anywhere">{{ nameOf(sound) }}</span>
        </span>
      </span>
    </UContextMenu>
  </div>
</template>

<script setup lang="ts">
import { useHoldMenu } from "bmo-ui/app/domain/holdmenu";
import { soundWords } from "~/domain/live-stage";
import { mayDelete } from "~/domain/messagemenu";

import type { ContextMenuItem } from "@nuxt/ui";
import type { FeedItem } from "~/domain/room";
import type { ChipState } from "~/domain/voice-chip-player";

interface Props {
  sounds: readonly FeedItem[];
  // Whether they stand inside a bubble, whose row is the one marked as read.
  inside?: boolean;
  // The row whose voice sounds or is about to, and where it stands.
  playing?: { key: string; state: ChipState } | null;
  // The row a quote just brought into view.
  flashed?: string | null;
  // Whether a live talk is on or opening, whose microphone would hear a sound played.
  talking?: boolean;
  selecting: boolean;
  administrator?: boolean;
  governs?: boolean;
  writable?: boolean;
}

const props = withDefaults(defineProps<Props>(), { inside: false, playing: null, flashed: null, talking: false, administrator: false, governs: false, writable: false });
const emit = defineEmits<{ voice: [item: FeedItem]; remove: [key: string] }>();
const { t } = useI18n();

const nameOf = (sound: FeedItem): string => soundWords(t, sound.sounds ?? []);
const stateOf = (sound: FeedItem): ChipState | null => (props.playing?.key === sound.key ? props.playing.state : null);

function iconOf(sound: FeedItem): string {
  const state = stateOf(sound);

  if (state === null) return "i-material-symbols-play-arrow";

  return state === "starting" ? "i-material-symbols-progress-activity" : "i-material-symbols-stop";
}

const deletable = (sound: FeedItem): boolean =>
  !props.selecting &&
  mayDelete({ administrator: props.administrator, governs: props.governs, writable: props.writable, mine: sound.look.side === "right" });

const menuOf = (sound: FeedItem): ContextMenuItem[] => [
  { label: t("common.action.delete"), icon: "i-material-symbols-delete-outline", onSelect: () => emit("remove", sound.key) }
];

// Whether the menu has answered the press under way, whose click then plays nothing.
let held = false;

function play(sound: FeedItem): void {
  if (!held) emit("voice", sound);

  held = false;
}

// A sound's own menu answers in place of the message's round it; a held finger on one with no menu opens neither.
function onContextMenu(event: MouseEvent, sound: FeedItem): void {
  if (deletable(sound)) {
    held = true;
    event.stopPropagation();
  } else if (!event.isTrusted) {
    event.preventDefault();
    event.stopPropagation();
  }
}

// A finger held here asks for the sound's menu, so the room's hold, which chooses a message, is not told of it.
function onTouchStart(event: TouchEvent): void {
  if (props.sounds.some(deletable)) event.stopPropagation();
}

const root = useTemplateRef<HTMLElement>("root");

useHoldMenu({ surface: () => root.value, open: () => props.sounds.some(deletable) });
</script>
