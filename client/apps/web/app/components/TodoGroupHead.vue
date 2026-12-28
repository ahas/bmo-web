<template>
  <div class="flex items-center gap-1 pb-1">
    <button
      type="button"
      class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md px-1 py-1 text-start hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
      :aria-expanded="!props.folded"
      @click="emit('toggle')"
    >
      <UIcon :name="props.folded ? 'i-material-symbols-chevron-right' : 'i-material-symbols-expand-more'" class="size-4 shrink-0 text-muted" />
      <span class="min-w-0 flex-1">
        <span class="block truncate text-sm font-semibold text-highlighted">{{ props.title }}</span>
        <span v-if="props.line" class="block truncate text-sm text-muted">{{ props.line }}</span>
      </span>
      <span class="shrink-0 text-sm text-muted tabular-nums">{{ countText(props.count) }}</span>
    </button>
    <UDropdownMenu v-if="props.menu?.length" :items="[...props.menu]" :content="{ align: 'end' }">
      <IconButton size="sm" icon="i-material-symbols-more-vert" :label="$t('common.action.more')" />
    </UDropdownMenu>
  </div>
  <p v-if="!props.folded && props.detail" class="px-6 pb-2 text-sm whitespace-pre-line text-muted">{{ props.detail }}</p>
</template>

<script setup lang="ts">
import { countText } from "~/domain/numbers";

import type { LentAction } from "~/domain/todo-lend";

const props = defineProps<{
  title: string;
  line?: string;
  detail?: string;
  menu?: readonly LentAction[];
  count: number;
  folded: boolean;
}>();

const emit = defineEmits<{ toggle: [] }>();
</script>
