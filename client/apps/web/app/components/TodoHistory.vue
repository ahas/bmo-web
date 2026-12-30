<template>
  <!-- Everything that happened to the item on one line, the latest first (docs/web.md, the TODO modal). -->
  <component :is="MovingList" v-if="props.entries.length > 0" tag="ol" class="flex flex-col">
    <li
      v-for="entry in props.entries"
      :key="entry.id"
      class="relative pb-3 ps-7 last:pb-0 before:absolute before:start-[7px] before:top-6 before:bottom-0 before:w-0.5 before:bg-(--ui-border) last:before:hidden"
    >
      <TodoHistoryEntry :entry="entry" :now="props.now" />
    </li>
  </component>
</template>

<script setup lang="ts">
import type { HistoryEntry } from "~/domain/item-history";

const props = defineProps<{ entries: HistoryEntry[]; now: number }>();
const MovingList = resolveComponent("MovingList");
</script>
