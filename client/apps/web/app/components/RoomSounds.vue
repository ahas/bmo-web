<template>
  <!-- The sounds of a live talk that are no speech, one faint run of words that wraps only where its width runs out:
       between the rows, or inside a bubble where they were heard between its sentences. A device's speech stands folded
       under one count after them (docs/web.md, 「Live talk」). -->
  <RoomFaintLine ref="line" data-sounds data-aside :inside="props.inside" @touchstart.passive="onTouchStart">
    <RoomSound v-for="sound in heard" :key="sound.key" v-bind="soundProps(sound)" @voice="emit('voice', sound)" @remove="emit('remove', sound.key)" />

    <!-- The content takes no width of its own, so opening it never widens the bubble holding it. -->
    <UCollapsible v-if="devices.length > 0" v-model:open="open" class="flex w-full min-w-0 flex-col" data-device-speech>
      <button
        type="button"
        class="group relative flex items-center gap-1 self-center rounded-sm transition-colors before:absolute before:-inset-1.5 before:content-[''] hover:text-default active:text-highlighted"
        :class="props.selecting ? 'pointer-events-none' : ''"
        :data-message-id="props.inside || open ? undefined : (devices.at(-1)?.messageId ?? undefined)"
        @click.stop
        @contextmenu.stop.prevent
        @touchstart.stop
      >
        <UIcon name="i-material-symbols-keyboard-arrow-down" class="size-4 shrink-0 group-data-[state=open]:rotate-180 motion-safe:transition-transform" />
        <span>{{ $t("room.label.sound_speech") }}</span>
        <UBadge v-bind="COUNT_BADGE" color="neutral" :label="countText(devices.length)" />
      </button>
      <template #content>
        <div class="flex w-0 min-w-full flex-wrap justify-center gap-3 pt-2">
          <RoomSound v-for="sound in devices" :key="sound.key" v-bind="soundProps(sound)" :label="stampOf(sound)" @voice="emit('voice', sound)" @remove="emit('remove', sound.key)" @restore="emit('restore', sound.key)" />
        </div>
      </template>
    </UCollapsible>
  </RoomFaintLine>
</template>

<script setup lang="ts">
import { useHoldMenu } from "bmo-ui/app/domain/holdmenu";
import { playClock } from "bmo-ui/app/domain/player";
import { formatTime } from "bmo-ui/app/domain/time";
import { deviceSpeech } from "~/domain/live-stage";
import { mayDelete, mayRestore } from "~/domain/messagemenu";
import { COUNT_BADGE, countText } from "~/domain/numbers";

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
  // Whether the reader can hold a live talk here, whose speech service is what hears a restored sound.
  live?: boolean;
  // The rows being restored.
  restoring?: ReadonlySet<string>;
}

const props = withDefaults(defineProps<Props>(), { inside: false, playing: null, flashed: null, talking: false, administrator: false, governs: false, writable: false, live: false, restoring: () => new Set<string>() });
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
  inside: props.inside,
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

useHoldMenu({ surface: () => line.value?.element ?? null, open: () => props.sounds.some(hasMenu) });
</script>
