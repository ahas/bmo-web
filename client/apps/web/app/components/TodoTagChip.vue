<!-- A tag an item carries: its colour as a dot before its name. -->
<template>
  <UBadge color="neutral" variant="subtle" size="sm">
    <span class="size-2 shrink-0 rounded-full" :class="FOLDER_SWATCHES[props.tag.color]" aria-hidden="true" />
    <slot>{{ props.tag.name }}</slot>
  </UBadge>
</template>

<script setup lang="ts">
import { FOLDER_SWATCHES } from "~/domain/folder-colours";

import type { TodoTag } from "#shared/types";

const props = defineProps<{ tag: TodoTag }>();
</script>
