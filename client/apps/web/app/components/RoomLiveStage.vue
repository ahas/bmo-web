<template>
  <!-- A live talk over the whole window (docs/web.md, 「Live talk」). Closing it, by Esc, Back or its button, only
       shrinks it: the talk is the page's and goes on. -->
  <UModal v-model:open="open" fullscreen :title="$t('room.action.live_talk')" :content="{ onCloseAutoFocus }" :ui="{ content: 'divide-y-0' }">
    <template #content>
      <div class="flex min-h-0 flex-1 flex-col">
        <header class="bmo-window-inset flex shrink-0 items-center gap-2 px-4 pt-[calc(var(--bmo-safe-top)+0.75rem)] pb-2">
          <span class="min-w-0 flex-1 truncate text-lg">{{ props.agent }}</span>
          <span class="shrink-0 text-sm text-muted" data-talk-road>{{ $t(ROAD_WORDS[props.road]) }}</span>
          <UButton
            icon="i-material-symbols-forum-outline"
            :color="listed ? 'primary' : 'neutral'"
            :variant="listed ? 'soft' : 'ghost'"
            size="lg"
            :aria-pressed="listed"
            :aria-label="$t('room.action.live_lines')"
            @click="listed = !listed"
          />
          <UButton icon="i-material-symbols-close-fullscreen" color="neutral" variant="ghost" size="lg" :aria-label="$t('room.action.live_shrink')" @click="open = false" />
        </header>

        <div class="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col items-center gap-4 px-4">
          <RoomLiveLight :taps="props.taps" />
          <div class="flex shrink-0 items-center gap-2 text-2xl">
            <UIcon :name="face.icon" class="size-7 shrink-0 text-primary" :class="face.moves" aria-hidden="true" />
            <span role="status">{{ $t(face.words) }}</span>
          </div>
          <div ref="scroller" class="min-h-32 w-full flex-1 overflow-y-auto" @scroll.passive="read">
            <div class="flex min-h-full flex-col justify-end gap-3 py-2">
              <template v-if="listed">
                <div v-for="line in props.lines" :key="line.key" class="flex min-w-0 flex-col">
                  <span class="truncate text-sm text-muted">{{ line.name }}</span>
                  <p v-if="line.words !== ''" class="break-words whitespace-pre-wrap">{{ line.words }}</p>
                </div>
              </template>
              <template v-else>
                <div v-for="line in latest" :key="line.who" class="flex min-w-0 flex-col">
                  <span class="truncate text-sm text-muted">{{ line.name }}</span>
                  <LiveSubtitle :key="line.key" class="text-xl" :text="line.words" :sound="line.sound" />
                </div>
              </template>
            </div>
          </div>
        </div>

        <footer class="mx-auto flex w-full max-w-2xl shrink-0 flex-col items-center gap-3 px-4 pt-2 pb-[calc(var(--bmo-safe-bottom)+1rem)]">
          <button
            v-if="props.times !== null"
            type="button"
            class="flex w-full min-w-0 flex-col gap-1 rounded-sm text-center text-sm text-muted tabular-nums hover:bg-elevated active:bg-accented"
            @click="props.times.messageId !== null && emit('jump', props.times.messageId)"
          >
            <span class="flex flex-wrap items-center justify-center gap-x-1">
              <template v-for="(part, index) in parts" :key="part.name">
                <span v-if="index > 0" aria-hidden="true">·</span>
                <span class="whitespace-nowrap">{{ part.words }}</span>
              </template>
              <span aria-hidden="true">·</span>
              <span class="whitespace-nowrap text-highlighted">{{ $t("room.label.live_total", { seconds: seconds(props.times.totalMs) }) }}</span>
            </span>
            <span class="flex h-1 w-full gap-px overflow-hidden rounded-full" aria-hidden="true">
              <span v-for="(part, index) in parts" :key="part.name" :style="{ flexGrow: part.ms }" :class="index % 2 === 0 ? 'bg-primary' : 'bg-primary/50'" />
            </span>
          </button>
          <p v-if="props.volumeHint" class="text-center text-sm text-muted">{{ $t("room.label.live_volume_hint") }}</p>
          <div class="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-4">
            <UButton
              v-if="props.speaker !== null"
              class="justify-self-end rounded-full"
              icon="i-material-symbols-volume-up"
              :color="props.speaker ? 'primary' : 'neutral'"
              :variant="props.speaker ? 'soft' : 'ghost'"
              size="xl"
              :aria-pressed="props.speaker"
              :aria-label="$t('room.action.live_speaker')"
              @click="emit('speaker')"
            />
            <UButton class="col-start-2 rounded-full p-4" color="error" :ui="{ leadingIcon: 'size-8' }" icon="i-material-symbols-close" :aria-label="$t('room.action.live_stop')" @click="emit('stop')" />
          </div>
        </footer>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { LIVE_STAGES } from "#shared/live-talk";

import { stateFace } from "~/domain/live-stage";

import type { Captions, LiveState, LiveTimes } from "~/domain/live-talk";
import type { TalkTaps } from "~/domain/live-talk-device";
import type { LiveStage, SoundRoad } from "#shared/live-talk";
import { ROAD_WORDS } from "~/domain/live-stage";
import type { ExactMessageId } from "#shared/types";

const props = defineProps<{
  state: LiveState;
  uneven: boolean;
  unable: boolean;
  road: SoundRoad;
  taps: TalkTaps | null;
  captions: Captions;
  person: string;
  agent: string;
  lines: { key: string; name: string; words: string }[];
  times: LiveTimes | null;
  speaker: boolean | null;
  volumeHint: boolean;
}>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ stop: []; speaker: []; jump: [messageId: ExactMessageId] }>();
const { t } = useI18n();

const face = computed(() => stateFace(props.state, props.uneven, props.unable));
const latest = computed(() =>
  [
    { who: "person", key: "person", name: props.person, words: props.captions.person, sound: undefined },
    { who: "agent", key: `agent:${props.captions.agentLine?.key}`, name: props.agent, words: props.captions.agent, sound: props.captions.agentLine }
  ].filter((line) => line.words !== "")
);

const seconds = (ms: number): string => (ms / 1000).toFixed(1);

const STAGE_WORDS: Record<LiveStage, string> = {
  quietMs: "room.label.live_quiet",
  hearingMs: "room.label.live_hearing",
  keptMs: "room.label.live_kept",
  enteredMs: "room.label.live_entered",
  recallMs: "room.label.live_recall",
  toolsMs: "room.label.live_tools",
  thinkingMs: "room.label.live_thinking",
  speakMs: "room.label.live_speak",
  voiceMs: "room.label.live_voice",
  playMs: "room.label.live_play",
  restMs: "room.label.live_rest"
};

const parts = computed(() =>
  LIVE_STAGES.flatMap((name) => {
    const ms = props.times?.[name];

    return ms === undefined ? [] : [{ name, ms, words: t(STAGE_WORDS[name], { seconds: seconds(ms) }) }];
  })
);

// The words are kept at their end unless the reader scrolled up.
const listed = ref(false);
const scroller = useTemplateRef<HTMLElement>("scroller");
let atEnd = true;

function read(): void {
  const element = scroller.value;

  if (element !== null) atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < 8;
}

function follow(): void {
  const element = scroller.value;

  if (element !== null && atEnd) element.scrollTop = element.scrollHeight;
}

watch([scroller, listed], () => {
  atEnd = true;
  follow();
}, { flush: "post" });
watch([() => props.captions, () => props.lines], follow, { flush: "post" });

// The focus is not handed back, which would raise a phone's keyboard over the room.
function onCloseAutoFocus(event: Event): void {
  event.preventDefault();
}
</script>
