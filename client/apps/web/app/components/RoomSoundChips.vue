<template>
  <!-- The sounds of a live talk heard at one place in a bubble's words, a chip each. A device's speech stands under one
       chip with their count, whose press stands their time chips after it (docs/web.md, 「Live talk」). -->
  <span ref="line" data-aside class="select-none" @touchstart.passive="onTouchStart">
    <RoomSoundChip v-for="sound in heard" :key="sound.key" v-bind="soundProps(sound)" @voice="emit('voice', sound)" @remove="emit('remove', sound.key)" />
    <span v-if="devices.length > 0" data-device-speech>
      <button
        type="button"
        class="relative mx-0.5 inline-flex max-w-full items-center gap-0.5 rounded-full align-middle text-sm leading-5 transition-colors before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-['']"
        :class="[chipLook(true), props.selecting ? 'pointer-events-none' : '']"
        :aria-expanded="open"
        @click.stop="open = !open"
        @contextmenu.stop.prevent
        @touchstart.stop
      >
        <UIcon name="i-material-symbols-keyboard-arrow-right" class="size-4 shrink-0 motion-safe:transition-transform" :class="open ? 'rotate-180' : ''" />
        <span class="min-w-0 truncate">{{ $t("room.label.sound_speech") }}</span>
        <UBadge v-bind="COUNT_BADGE" color="neutral" :label="countText(devices.length)" />
      </button>
      <template v-if="open">
        <RoomSoundChip v-for="sound in devices" :key="sound.key" v-bind="soundProps(sound)" :label="stampOf(sound)" @voice="emit('voice', sound)" @remove="emit('remove', sound.key)" @restore="emit('restore', sound.key)" />
      </template>
    </span>
  </span>
</template>

<script setup lang="ts">
import { useHoldMenu } from "bmo-ui/app/domain/holdmenu";
import { playClock } from "bmo-ui/app/domain/player";
import { formatTime } from "bmo-ui/app/domain/time";
import { chipLook } from "~/domain/chips";
import { deviceSpeech } from "~/domain/live-stage";
import { mayDelete, mayRestore } from "~/domain/messagemenu";
import { COUNT_BADGE, countText } from "~/domain/numbers";

import type { FeedItem } from "~/domain/room";
import type { ChipState } from "~/domain/voice-chip-player";

interface Props {
  sounds: readonly FeedItem[];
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
  // Whether the reader can hold a live talk here, whose speech service is what hears a restored sound.
  live?: boolean;
  // The rows being restored.
  restoring?: ReadonlySet<string>;
}

const props = withDefaults(defineProps<Props>(), { playing: null, flashed: null, talking: false, administrator: false, governs: false, writable: false, live: false, restoring: () => new Set<string>() });
const emit = defineEmits<{ voice: [item: FeedItem]; remove: [key: string]; restore: [key: string] }>();

const heard = computed<FeedItem[]>(() => props.sounds.filter((sound) => !deviceSpeech(sound)));
const devices = computed<FeedItem[]>(() => props.sounds.filter(deviceSpeech));
const open = ref(false);

watch(
  () => props.flashed,
  (key) => {
    if (devices.value.some((sound) => sound.key === key)) open.value = true;
  },
  { immediate: true }
);

const stampOf = (sound: FeedItem): string => [formatTime(sound.sentAt), ...(sound.voiceSeconds === undefined ? [] : [playClock(sound.voiceSeconds)])].join(" · ");

const deletable = (sound: FeedItem): boolean =>
  !props.selecting &&
  mayDelete({ administrator: props.administrator, governs: props.governs, writable: props.writable, mine: sound.look.side === "right" });

const restorable = (sound: FeedItem): boolean =>
  !props.selecting &&
  props.live &&
  deviceSpeech(sound) &&
  mayRestore({ administrator: props.administrator, writable: props.writable, mine: sound.look.side === "right", recorded: sound.voiceNote !== undefined });

const soundProps = (sound: FeedItem) => ({
  sound,
  state: props.playing?.key === sound.key ? props.playing.state : null,
  flashed: props.flashed === sound.key,
  talking: props.talking,
  selecting: props.selecting,
  deletable: deletable(sound),
  restorable: restorable(sound),
  restoring: props.restoring.has(sound.key)
});

const hasMenu = (sound: FeedItem): boolean => deletable(sound) || restorable(sound);

// A finger held here asks for the sound's menu, so the room's hold, which chooses a message, is not told of it.
function onTouchStart(event: TouchEvent): void {
  if (props.sounds.some(hasMenu)) event.stopPropagation();
}

const line = useTemplateRef("line");

useHoldMenu({ surface: () => line.value, open: () => props.sounds.some(hasMenu) });
</script>
