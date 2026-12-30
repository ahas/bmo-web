<template>
  <!-- What an item is, in two readings (docs/web.md, the TODO modal). `goal` is what the work is to reach; a row raised
       before an item's own words were three carries its brief alone, and it stands there as it was written, part by
       part where a chat agent wrote it in parts. `asked` is the words it was asked in, what stands around the work and
       the owner's own word on it. -->
  <section v-if="props.show === 'goal' && (goal !== '' || parts.length > 0)" class="flex min-w-0 flex-col gap-2" :aria-label="$t('todo.label.goal')">
    <p class="text-sm font-medium text-muted">{{ $t("todo.label.goal") }}</p>

    <TranslatedText v-if="goal !== ''" :text="goal" class="text-sm text-highlighted" />

    <div v-for="(part, index) in parts" :key="index" class="min-w-0">
      <template v-if="part.kind === 'block'">
        <p class="text-sm font-medium text-muted">{{ part.label }}</p>
        <p class="text-sm text-muted">{{ readableSource(part.source) }}</p>
        <MarkdownText :text="part.text" class="mt-1 text-sm text-highlighted" />
      </template>

      <template v-else-if="part.kind === 'conversation'">
        <p class="text-sm font-medium text-muted">{{ part.title }}</p>

        <div class="mt-1">
          <div v-for="(entry, at) in part.entries" :key="at" class="mb-2 last:mb-0">
            <p class="text-sm">
              <span class="font-medium" :class="entry.reply ? 'text-muted' : 'text-primary'">{{ entry.label }}</span>
              <span class="text-muted"> · {{ readableSource(entry.source) }}</span>
            </p>
            <MarkdownText :text="entry.text" class="text-sm text-highlighted" />
          </div>
        </div>
      </template>

      <MarkdownText v-else :text="part.text" class="text-sm text-highlighted" />
    </div>
  </section>

  <div v-else-if="props.show === 'asked' && (words.length > 0 || background !== '' || item.note !== null)" class="flex min-w-0 flex-col gap-3">
    <div v-if="words.length > 0" class="flex flex-col gap-2">
      <div v-for="(word, at) in words" :key="at">
        <p class="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
          <span class="font-medium break-words text-primary">{{ word.who }}</span>
          <span class="text-muted tabular-nums">{{ formatStamp(word.at) }}</span>
        </p>

        <TranslatedText :text="word.text" class="text-sm text-highlighted" />
      </div>
    </div>

    <div v-if="background !== ''">
      <p class="text-sm font-medium text-muted">{{ $t("todo.label.background") }}</p>
      <TranslatedText :text="background" class="mt-1 text-sm text-highlighted" />
    </div>

    <!-- The owner's own word on this item, kept apart from the instruction it rides with. -->
    <div v-if="item.note !== null">
      <p class="text-sm font-medium text-primary">{{ $t("todo.label.owner_note") }}</p>
      <MarkdownText :text="item.note" class="mt-1 text-sm text-highlighted" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { formatStamp } from "bmo-ui/app/domain/time";
import { instructionParts, readableSource } from "~/domain/todos";

import type { TodoItem } from "#shared/types";

const props = defineProps<{ item: TodoItem; show: "goal" | "asked" }>();

const { t } = useI18n();

const goal = computed(() => (props.item.goal?.trim() === "" ? "" : (props.item.goal ?? "")));
// A row with a goal says its own three things; only one without carries them in its brief.
const parts = computed(() => (props.item.goal === null ? instructionParts(t, props.item.instruction) : []));
const words = computed(() => (props.item.goal === null ? [] : (props.item.conversation ?? [])));
const background = computed(() => (props.item.goal === null || props.item.background?.trim() === "" ? "" : (props.item.background ?? "")));
</script>
