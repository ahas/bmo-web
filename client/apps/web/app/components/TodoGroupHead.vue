<template>
  <div class="flex items-center gap-1 pb-1">
    <UButton
      color="neutral"
      variant="ghost"
      size="sm"
      class="min-w-0 flex-1 justify-start gap-1.5 px-1 text-start"
      :icon="props.folded ? 'i-material-symbols-chevron-right' : 'i-material-symbols-expand-more'"
      :aria-expanded="!props.folded"
      @click="emit('toggle')"
    >
      <span class="min-w-0 flex-1">
        <span class="block truncate font-semibold text-highlighted">{{ props.title }}</span>
        <span v-if="props.line" class="block break-keep whitespace-normal font-normal text-muted">{{ props.line }}</span>
      </span>
      <span class="shrink-0 font-normal text-muted tabular-nums">{{ countText(props.count) }}</span>
    </UButton>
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
