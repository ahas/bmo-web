<template>
  <!-- A live talk shrunk to a bar over the input box (docs/web.md, 「Live talk」): a press on the state or the words
       opens the full view again. -->
  <div class="flex min-w-0 items-center gap-2">
    <button type="button" class="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-sm text-start text-sm hover:bg-elevated active:bg-accented" @click="emit('enlarge')">
      <UIcon :name="face.icon" class="size-4 shrink-0 text-primary" :class="face.moves" aria-hidden="true" />
      <span role="status" :class="props.who ? 'min-w-0 truncate' : 'shrink-0'" class="text-muted">{{ props.who || $t(face.words) }}</span>
      <LiveSubtitle v-if="subtitled" :key="words.key" class="min-w-0 flex-1" :text="words.text" :sound="words.sound" :lines="1" />
    </button>
    <UTooltip :text="$t('room.action.live_enlarge')">
      <UButton icon="i-material-symbols-open-in-full" color="neutral" variant="ghost" size="sm" :aria-label="$t('room.action.live_enlarge')" @click="emit('enlarge')" />
    </UTooltip>
    <UTooltip :text="$t('room.action.live_stop')">
      <UButton icon="i-material-symbols-close" color="neutral" variant="ghost" size="sm" :aria-label="$t('room.action.live_stop')" @click="emit('stop')" />
    </UTooltip>
  </div>
</template>

<script setup lang="ts">
import { stateFace } from "~/domain/live-stage";

import type { Captions, LiveState } from "~/domain/live-talk";

const props = defineProps<{
  state: LiveState;
  uneven: boolean;
  unable: boolean;
  captions: Captions;
  tail?: boolean;
  // Said in place of the state, naming who cannot answer in a talk of several.
  who?: string;
}>();
const emit = defineEmits<{ enlarge: []; stop: [] }>();

const face = computed(() => stateFace(props.state, props.uneven, props.unable));
// The person's words while they are being said, else the agent's last, else the person's.
const words = computed(() => {
  const { person, agent, agentLine, messageId } = props.captions;

  if (agent === "" || (person !== "" && messageId === undefined)) return { key: "person", text: person, sound: undefined };

  return { key: `agent:${agentLine?.key}`, text: agent, sound: agentLine };
});
// Words that a talk cannot answer stand in place of the subtitle.
const subtitled = computed(() => words.value.text !== "" && face.value.words !== "room.status.live_unable");
</script>
