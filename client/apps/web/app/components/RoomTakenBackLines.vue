<template>
  <!-- The lines taken back at one end of a bubble, under one small button whose press stands their words right below
       it (docs/web.md, 「Live talk」). -->
  <div data-aside data-taken-back class="min-w-0 select-none text-sm text-muted">
    <UCollapsible v-if="words.length > 0" v-model:open="open">
      <button
        type="button"
        class="group relative flex max-w-full items-center gap-1 rounded-sm transition-colors before:absolute before:-inset-x-1.5 before:-inset-y-0.5 before:content-[''] hover:text-default active:text-highlighted"
        :class="props.selecting ? 'pointer-events-none' : ''"
        @click.stop
      >
        <UIcon name="i-material-symbols-cancel-outline" class="size-4 shrink-0" aria-hidden="true" />
        <span class="min-w-0 truncate">{{ $t("room.label.taken_back") }}</span>
        <UBadge v-if="props.lines.length > 1" v-bind="COUNT_BADGE" color="neutral" :label="countText(props.lines.length)" />
        <UIcon name="i-material-symbols-keyboard-arrow-down" class="size-4 shrink-0 group-data-[state=open]:rotate-180 motion-safe:transition-transform" />
      </button>
      <template #content>
        <p v-for="line in words" :key="line.key" class="mt-1 border-s-2 border-default ps-2 text-toned whitespace-pre-wrap break-words select-text">{{ line.takenBackText }}</p>
      </template>
    </UCollapsible>
    <span v-else class="flex min-w-0 items-center gap-1">
      <UIcon name="i-material-symbols-cancel-outline" class="size-4 shrink-0" aria-hidden="true" />
      <span class="min-w-0 truncate">{{ $t("room.label.taken_back") }}</span>
      <UBadge v-if="props.lines.length > 1" v-bind="COUNT_BADGE" color="neutral" :label="countText(props.lines.length)" />
    </span>
  </div>
</template>

<script setup lang="ts">
import { COUNT_BADGE, countText } from "~/domain/numbers";

import type { FeedItem } from "~/domain/room";

const props = defineProps<{ lines: readonly FeedItem[]; selecting: boolean }>();

const words = computed<FeedItem[]>(() => props.lines.filter((line) => (line.takenBackText ?? "") !== ""));
const open = ref(false);
</script>
