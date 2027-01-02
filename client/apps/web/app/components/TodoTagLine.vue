<!-- The tags under the panel's state tabs, each pressed on and off; with none on, every row stands. One line, which
     slides sideways on its own where it runs over. -->
<template>
  <div role="group" :aria-label="$t('tag.label.filter')" class="flex shrink-0 gap-1 overflow-x-auto border-b border-default px-3 py-2">
    <UButton
      v-for="tag in props.tags"
      :key="tag.id"
      size="sm"
      class="shrink-0"
      :color="props.pressed.includes(tag.id) ? 'primary' : 'neutral'"
      :variant="props.pressed.includes(tag.id) ? 'soft' : 'ghost'"
      :aria-pressed="props.pressed.includes(tag.id)"
      :data-tooltip="tag.description || undefined"
      @click="emit('toggle', tag.id)"
    >
      <span class="size-2 shrink-0 rounded-full" :class="FOLDER_SWATCHES[tag.color]" aria-hidden="true" />
      {{ tag.name }}
    </UButton>
  </div>
</template>

<script setup lang="ts">
import { FOLDER_SWATCHES } from "~/domain/folder-colours";

import type { TodoTag } from "#shared/types";

const props = defineProps<{ tags: TodoTag[]; pressed: readonly string[] }>();

const emit = defineEmits<{ toggle: [id: string] }>();
</script>
