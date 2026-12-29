<template>
  <!-- The one line on what the item waits for or is stuck on (docs/web.md, the TODO modal): a band as wide as the
       window, in the warning tone where the work is stuck. Where there is more than the line says, its arrow's press
       covers the whole row and unfolds it under the line; the item it names and how long it has stood lie over that
       press and answer their own. The line is cut only while something stands folded under it, and wraps otherwise. It reads the
       panel's clock itself, so a tick redraws this band alone. -->
  <div v-if="strip !== null" class="shrink-0 text-sm tabular-nums" :class="strip.tone === 'warning' ? 'badge-ink bg-warning/10 text-warning' : 'bg-elevated text-default'" data-item-head-strip>
    <div class="relative flex min-w-0 gap-2 px-4 py-2" :class="cut ? 'items-center' : 'items-start'">
      <UIcon :name="strip.icon" class="size-4 shrink-0" :class="cut ? '' : 'mt-0.5'" />
      <span class="min-w-0 break-keep">{{ strip.lead }}</span>
      <span class="flex min-w-16 flex-1 gap-x-1" :class="cut ? 'items-center' : 'flex-wrap items-baseline'">
        <template v-if="!(shown && strip.restated)">
          <button
            v-if="strip.link !== null && strip.item !== null"
            type="button"
            class="relative z-10 min-w-0 cursor-pointer text-left text-primary hover:underline active:opacity-75"
            :class="cut ? 'truncate' : 'break-words'"
            @click="emit('open', strip.item)"
          >
            {{ strip.link }}
          </button>
          <span v-if="strip.text !== ''" class="min-w-0" :class="[cut ? 'truncate' : 'wrap-anywhere', strip.code ? 'font-mono' : '', aside]">{{ strip.text }}</span>
        </template>
      </span>
      <span v-if="strip.count !== null" class="shrink-0">{{ strip.count }}</span>
      <HintTip v-if="strip.elapsed !== null" :text="strip.since ?? undefined" tabindex="0" class="relative z-10 shrink-0" :class="aside">{{ strip.elapsed }}</HintTip>
      <button
        v-if="unfolds"
        type="button"
        class="flex shrink-0 cursor-pointer after:absolute after:inset-0 hover:after:bg-current/5 focus-visible:outline-none focus-visible:after:-outline-offset-2 focus-visible:after:outline-solid active:after:bg-current/10"
        :aria-expanded="shown"
        :aria-label="strip.lead"
        @click="open = !open"
      >
        <UIcon name="i-material-symbols-keyboard-arrow-down-rounded" class="size-4 transition-transform motion-reduce:transition-none" :class="shown ? 'rotate-180' : ''" />
      </button>
    </div>

    <ul v-if="shown" class="flex max-h-[40dvh] flex-col gap-2 overflow-y-auto overscroll-contain ps-10 pe-4 pb-3">
      <li v-for="one in strip.entries" :key="one.key" class="flex min-w-0 flex-col">
        <p v-if="one.label !== null" class="font-medium">{{ one.label }}</p>
        <p v-if="one.link !== null || one.text !== null" class="min-w-0 break-words">
          <button v-if="one.link !== null && one.item !== null" type="button" class="cursor-pointer text-left text-primary hover:underline active:opacity-75" @click="emit('open', one.item)">{{ one.link }}</button>
          {{ one.text }}
        </p>
        <p v-if="one.command !== null" class="font-mono whitespace-pre-wrap wrap-anywhere">{{ one.command }}</p>
        <p v-if="one.detail !== ''" :class="strip.tone === 'warning' ? '' : 'text-muted'">{{ one.detail }}</p>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { headStrip } from "~/domain/item-head";
import { useTodoClock } from "~/domain/todo-clock";

import type { waitingWords } from "#shared/queue-standing";
import type { TodoItem } from "#shared/types";

interface Props {
  item: TodoItem;
  // The item's own wait condition in words.
  wait: ReturnType<typeof waitingWords>;
}

const props = defineProps<Props>();
const emit = defineEmits<{ open: [item: number] }>();

const { t } = useI18n();
const clock = useTodoClock();
const open = ref(false);
const strip = computed(() => headStrip(t, props.item, props.wait, clock.value));
const unfolds = computed(() => (strip.value?.entries.length ?? 0) > 0);
// A line that changes to one with nothing under it stands folded, whatever was last pressed.
const shown = computed(() => open.value && unfolds.value);
// A command line stays cut while unfolded, the list holding it whole.
const cut = computed(() => unfolds.value && (!shown.value || strip.value?.code === true));
// What the line adds to its lead stands muted, save on a warning, which is one colour.
const aside = computed(() => (strip.value?.tone === "warning" ? "" : "text-muted"));
</script>
