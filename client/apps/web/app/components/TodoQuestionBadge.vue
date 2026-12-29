<template>
  <!-- An item waiting on the owner's answer says so with one chip, on its row beside its state and in the opened item
       beside its state (docs/web.md, 「A job standing on a question says so where the owner looks」). A question is open
       until it is settled, whether its time has run out or not, so the chip stands as long as one is unsettled. It is
       pressed to reach the card the question is answered on. The opened item's chip says how many are open. -->
  <ChipButton
    v-if="open > 0"
    color="warning"
    :icon="props.count ? 'i-material-symbols-contact-support-outline' : 'i-material-symbols-help-outline'"
    :label="props.count ? $t('todo.label.answers_needed', { n: open }) : $t('todo.label.awaiting_question')"
    @click.stop="emit('press')"
  />
</template>

<script setup lang="ts">
import { questionState } from "~/domain/questions";

import type { JobQuestion } from "#shared/types";

interface Props {
  // The questions the item's jobs asked that are not yet settled.
  questions: JobQuestion[];
  // Whether the chip says how many are open.
  count?: boolean;
}

const props = withDefaults(defineProps<Props>(), { count: false });

const emit = defineEmits<{
  // The reader asked for the card the question is answered on.
  press: [];
}>();

const open = computed(() => props.questions.filter((question) => questionState(question) === "open").length);
</script>
