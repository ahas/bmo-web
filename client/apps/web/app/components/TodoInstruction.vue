<template>
  <!-- What an item is, in two readings (docs/web.md, the TODO modal). `goal` is what the work is to reach; a row raised
       before an item's own words were three carries its brief alone, and it stands there as it was written, part by
       part where a chat agent wrote it in parts. `asked` is the words it was asked in, what stands around the work and
       the owner's own word on it. -->
  <section v-if="props.show === 'goal' && (goal !== '' || parts.length > 0)" class="flex min-w-0 flex-col gap-2" :aria-label="$t('todo.label.goal')">
    <h3 class="text-base font-semibold text-highlighted">{{ $t("todo.label.goal") }}</h3>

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

  <div v-else-if="props.show === 'asked' && hasAsked(item)" class="flex min-w-0 flex-col gap-3">
    <div v-if="words.length > 0" class="flex flex-col gap-2 border-s-2 border-primary ps-3">
      <div v-for="(word, at) in words" :key="at">
        <p class="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
          <span class="font-medium break-words text-primary">{{ word.who }}</span>
          <span class="text-muted tabular-nums">{{ formatStamp(word.at) }}</span>
        </p>

        <TranslatedText :text="said.get(at)?.words ?? word.text" class="text-sm text-highlighted" />

        <TodoVoiceChip
          v-if="said.get(at)?.recording != null"
          class="mt-1"
          :chat-id="said.get(at)!.roomId"
          :message-id="said.get(at)!.messageId"
          :place="said.get(at)!.recording!"
          :seconds="said.get(at)!.seconds"
        />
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
import { askedOf, hasAsked, instructionParts, readableSource } from "~/domain/todos";

import type { TodoItem, TodoSpokenLine } from "#shared/types";

const props = defineProps<{ item: TodoItem; show: "goal" | "asked" }>();

const { t } = useI18n();

const goal = computed(() => (props.item.goal?.trim() === "" ? "" : (props.item.goal ?? "")));
// A row with a goal says its own three things; only one without carries them in its brief.
const parts = computed(() => (props.item.goal === null ? instructionParts(t, props.item.instruction) : []));
const words = computed(() => askedOf(props.item).words);
const background = computed(() => askedOf(props.item).background);

const spoken = ref<TodoSpokenLine[]>([]);
// What was said aloud by the place of its piece in the conversation, one rewritten since it was read left out.
const said = computed(() => new Map(spoken.value.filter((line) => words.value[line.index]?.at === line.at).map((line) => [line.index, line])));

// Read as it stands at once, and once more, waited for, where something is still to be heard or mended.
async function readSpoken(): Promise<void> {
  const id = props.item.id;

  spoken.value = [];

  if (props.show !== "asked" || words.value.length === 0) return;

  const read = (wait: boolean): Promise<TodoSpokenLine[] | null> =>
    $fetch<TodoSpokenLine[]>(`/api/todos/${id}/spoken`, wait ? { query: { wait: 1 } } : {}).catch(() => null);
  const first = await read(false);

  if (first === null || props.item.id !== id) return;

  spoken.value = first;

  if (first.every((line) => line.settled)) return;

  const second = await read(true);

  if (second !== null && props.item.id === id) spoken.value = second;
}

onMounted(() => {
  watch(() => [props.item.id, props.show, words.value.length], readSpoken, { immediate: true });
});
</script>
