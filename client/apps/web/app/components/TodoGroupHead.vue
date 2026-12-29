<template>
  <!-- The heading's one line stays at the top while its rows scroll, past the list's own top padding. -->
  <div class="sticky -top-3 z-10 flex items-center gap-1 bg-default py-1">
    <UButton
      color="neutral"
      variant="ghost"
      size="sm"
      class="min-w-0 flex-1 justify-start gap-1.5 px-1 text-start"
      :icon="props.folded ? 'i-material-symbols-chevron-right' : 'i-material-symbols-expand-more'"
      :aria-expanded="!props.folded"
      @click="emit('toggle')"
    >
      <span class="min-w-0 flex-1 truncate font-semibold text-highlighted">{{ props.title }}</span>
      <UProgress v-if="props.progress && props.progress.all > 0" :model-value="share" size="sm" class="w-12 shrink-0" />
      <span class="shrink-0 font-normal text-muted tabular-nums">{{ props.count }}</span>
    </UButton>
    <UDropdownMenu v-if="props.menu?.length" :items="[...props.menu]" :content="{ align: 'end' }">
      <IconButton size="sm" icon="i-material-symbols-more-vert" :label="$t('common.action.more')" />
    </UDropdownMenu>
  </div>
  <p v-if="props.line" class="break-keep px-6 pb-1 text-sm text-muted">{{ props.line }}</p>
  <p v-if="!props.folded && props.detail" class="px-6 pb-2 text-sm whitespace-pre-line text-muted">{{ props.detail }}</p>
</template>

<script setup lang="ts">
import type { LentAction } from "~/domain/todo-lend";

const props = defineProps<{
  title: string;
  line?: string;
  detail?: string;
  menu?: readonly LentAction[];
  count: string;
  progress?: { done: number; all: number };
  folded: boolean;
}>();

const emit = defineEmits<{ toggle: [] }>();
const share = computed(() => (props.progress === undefined ? 0 : Math.round((props.progress.done / props.progress.all) * 100)));
</script>
