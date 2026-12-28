<template>
  <!-- Keyed by its queue, so another queue's panel starts from its own choices and its own reads. -->
  <TodoPanel :key="props.queue" v-bind="props" :place="place" in-tab />
</template>

<script setup lang="ts">
import { SIDE_PLACE } from "~/domain/side-lend";
import { lentPanelMounted } from "~/domain/todo-lend";

import type { LentTodoPanelProps } from "~/domain/todo-lend";

const props = defineProps<LentTodoPanelProps>();
// The panel's two copies draw the item window by where each stands, so this one stands where the panel holding it does.
const place = inject(SIDE_PLACE, "aside");

onMounted(() => lentPanelMounted[place]++);
onBeforeUnmount(() => lentPanelMounted[place]--);
</script>
