<template>
  <!-- One entry: what it is and whose, over its words held to two lines until it is pressed. Words held cut take no
       press of their own, so the press on them opens the entry; the line asking a translation stands above the cut. -->
  <UIcon :name="face.icon" class="absolute start-0 top-0.5 size-4" :class="face.tone" aria-hidden="true" />

  <div :class="face.box">
    <component
      :is="clipped ? 'button' : 'div'"
      :type="clipped ? 'button' : undefined"
      :aria-expanded="clipped ? open : undefined"
      class="flex w-full min-w-0 items-start gap-2 text-start text-sm"
      :class="clipped ? 'rounded-md transition-colors hover:bg-elevated active:bg-accented' : ''"
      @click="open = clipped && !open"
    >
      <span class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
        <span class="font-medium" :class="face.word">{{ face.title }}</span>
        <span v-for="(part, at) in face.parts" :key="at" class="min-w-0 break-words text-muted">{{ part }}</span>
      </span>
      <UTooltip :text="formatStamp(props.entry.at)">
        <span class="shrink-0 text-muted tabular-nums">{{ clockUnder(props.entry.at, dayKey(props.now)) }}</span>
      </UTooltip>
      <UIcon v-if="clipped" name="i-material-symbols-keyboard-arrow-down" class="mt-0.5 size-4 shrink-0 text-muted" :class="open ? 'rotate-180' : ''" aria-hidden="true" />
    </component>

    <TranslatedText v-if="written !== null" :text="written" class="mt-1">
      <template #default="{ text }">
        <div @click="open = open || clipped">
          <div
            class="overflow-hidden transition-[max-height] duration-(--bmo-motion-unfold) ease-(--bmo-ease-move) motion-reduce:transition-none"
            :class="[open ? '' : 'max-h-10', clipped && !open ? '[mask-image:linear-gradient(to_bottom,black_50%,transparent)]' : '']"
            :style="open ? { maxHeight: `${height}px` } : undefined"
            :inert="clipped && !open"
          >
            <div ref="content" class="flow-root">
              <MarkdownText :text="text" class="text-sm" />
            </div>
          </div>
        </div>
      </template>
    </TranslatedText>

    <div v-else-if="card !== null" class="mt-1" @click="open = open || clipped">
      <div
        class="overflow-hidden transition-[max-height] duration-(--bmo-motion-unfold) ease-(--bmo-ease-move) motion-reduce:transition-none"
        :class="[open ? '' : 'max-h-10', clipped && !open ? '[mask-image:linear-gradient(to_bottom,black_50%,transparent)]' : '']"
        :style="open ? { maxHeight: `${height}px` } : undefined"
        :inert="clipped && !open"
      >
        <div ref="content" class="flow-root">
          <MarkdownText :text="card.question" class="text-sm text-muted" />
          <p v-if="card.answer !== null" class="mt-1 text-sm break-words text-highlighted">→ {{ card.answer }}</p>
        </div>
      </div>
    </div>

    <p v-else class="mt-1 text-sm text-muted">{{ $t("todo.message.review_no_body") }}</p>
  </div>
</template>

<script setup lang="ts">
import { clockUnder, dayKey, formatStamp } from "bmo-ui/app/domain/time";
import { questionCard, questionTone } from "~/domain/questions";
import { receivedWord } from "~/domain/received-word";
import { REPORT_KIND_LABELS, REVIEW_KIND_LABELS, reviewCheckLabel } from "~/domain/todos";
import { isWritten } from "~/domain/written-body";

import type { HistoryEntry } from "~/domain/item-history";

const props = defineProps<{ entry: HistoryEntry; now: number }>();
const { t } = useI18n();

// Two lines of the small text, as `max-h-10` holds them.
const HELD_PX = 40;

const open = ref(false);
const height = ref(0);
const clipped = computed(() => height.value > HELD_PX);
const content = useTemplateRef<HTMLElement>("content");
const watcher = import.meta.client ? new ResizeObserver(() => (height.value = content.value?.offsetHeight ?? 0)) : null;

watch(content, (element) => {
  watcher?.disconnect();
  if (element !== null) watcher?.observe(element);
});
onBeforeUnmount(() => watcher?.disconnect());

const card = computed(() => (props.entry.kind === "question" ? questionCard(t, props.entry.question, props.now) : null));

// The words held under the line: none for a question, which stands its own, or for a body that says nothing.
const written = computed(() => {
  const entry = props.entry;

  if (entry.kind === "question") return null;

  const body = entry.kind === "report" ? entry.report.body : entry.review.body;

  return isWritten(body) ? body : null;
});

const face = computed(() => {
  const entry = props.entry;

  if (entry.kind === "report") {
    const final = entry.report.kind === "final";

    return {
      icon: "i-material-symbols-description-outline",
      tone: final ? "text-success" : "text-muted",
      word: final ? "text-success" : "text-highlighted",
      box: "",
      title: receivedWord(t, REPORT_KIND_LABELS, entry.report.kind),
      parts: entry.report.actor === "" ? [] : [entry.report.actor]
    };
  }

  if (entry.kind === "question") {
    return {
      icon: "i-material-symbols-help-outline",
      tone: "text-muted",
      word: "",
      box: `rounded-md border px-2 py-1 ${questionTone(card.value!)}`,
      title: t("todo.title.questions"),
      parts: [card.value!.status, entry.question.asker]
    };
  }

  const { review } = entry;
  const tone = review.kind === "rejection" ? "text-warning" : review.kind === "accepted" ? "text-success" : null;
  const stage = review.stage === null ? t("todo.label.review_final", { round: review.round }) : t("todo.label.review_stage", { stage: review.stage, round: review.round });

  return {
    icon: "i-material-symbols-fact-check-outline",
    tone: tone ?? "text-muted",
    word: tone ?? "text-highlighted",
    box: "",
    title: receivedWord(t, REVIEW_KIND_LABELS, review.kind),
    parts: [stage, ...(review.check === null ? [] : [reviewCheckLabel(t, review.check)]), ...(review.actor === "" ? [] : [review.actor])]
  };
});
</script>
