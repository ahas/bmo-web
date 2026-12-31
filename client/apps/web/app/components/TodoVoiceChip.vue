<template>
  <!-- The play chip of one thing said aloud, its recording served as the room's own is. It is off while a live talk
       runs, so the talk's microphone never hears it. -->
  <button
    type="button"
    class="relative flex w-fit items-center gap-1 rounded-sm text-sm tabular-nums transition-colors before:absolute before:-inset-2 before:content-[''] disabled:opacity-50"
    :class="chipLook(true)"
    :aria-label="label"
    :disabled="talking"
    @click="toggle(row)"
  >
    <UIcon :name="icon" class="size-4 shrink-0" :class="{ 'animate-spin': state === 'starting' }" />
    <span v-if="props.seconds !== null">{{ playClock(props.seconds) }}</span>
  </button>
</template>

<script setup lang="ts">
import { playClock } from "bmo-ui/app/domain/player";
import { liveTalkingState } from "~/domain/briefing";
import { chipLook } from "~/domain/chips";
import { useVoiceChipPlayer } from "~/domain/voice-chip-player";
import { voiceFailureText } from "~/domain/live-talk";

import type { ChipRow } from "~/domain/voice-chip-player";
import type { ExactMessageId } from "#shared/types";

const props = defineProps<{ chatId: number; messageId: ExactMessageId; place: number; seconds: number | null }>();

const { t } = useI18n();
const toast = useToast();
const talking = liveTalkingState();

const { state, toggle, stop } = useVoiceChipPlayer(props.chatId, (reason) => toast.add({ title: voiceFailureText(t, reason), color: "error" }));

const row = computed<ChipRow>(() => ({ key: props.messageId, messageId: props.messageId, voiceNote: { id: props.place } }));
const icon = computed(() => (state.value === "starting" ? "i-material-symbols-progress-activity" : state.value === "playing" ? "i-material-symbols-pause" : "i-material-symbols-play-arrow"));
const label = computed(() => (state.value === null ? t("room.action.voice_play") : state.value === "paused" ? t("room.action.voice_resume") : t("room.action.voice_pause")));

watch(talking, (on) => {
  if (on) stop();
});
</script>
