<!-- A tag an item carries: its colour as a dot before its name. -->
<template>
  <UBadge color="neutral" variant="subtle" size="sm" class="max-w-full min-w-0">
    <span class="size-2 shrink-0 rounded-full" :class="FOLDER_SWATCHES[props.tag.color]" aria-hidden="true" />
    <span class="truncate">{{ props.tag.name }}</span>
  </UBadge>
</template>

<script setup lang="ts">
import { FOLDER_SWATCHES } from "~/domain/folder-colours";

import type { TodoTag } from "#shared/types";

const props = defineProps<{ tag: TodoTag }>();
</script>
