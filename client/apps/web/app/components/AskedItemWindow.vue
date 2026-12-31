<template>
  <!-- The item an address asked for, in a window of its own over whatever stands: one layer of the back gesture,
       opening no drawer and turning no tab (docs/web.md, 「A window an address opens」). -->
  <TodoPanel v-if="asked !== null" place="aside" item-only :ask="asked" @close="emit('close')" />
</template>

<script setup lang="ts">
import { todoOfQuery } from "#shared/paths";
import { useWindowAsk } from "~/domain/asked-window";

const emit = defineEmits<{ close: [] }>();

// Stands from the first asking on, so what is typed into the window lives as long as it does.
const asked = shallowRef<{ id: number } | null>(null);

useWindowAsk("todo", (ask) => {
  const id = todoOfQuery(ask.query.todo);

  if (id !== null) asked.value = { id };
});
</script>
