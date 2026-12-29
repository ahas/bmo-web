<template>
  <!-- A row's drag handle, and the control beside it where one is given, there only while the list is being arranged:
       their box opens and closes by width alone, so the row keeps its height and place. -->
  <Transition
    enter-from-class="w-0!"
    leave-to-class="w-0!"
    enter-active-class="transition-[width] duration-(--bmo-motion-unfold) ease-(--bmo-ease-move)"
    leave-active-class="transition-[width] duration-(--bmo-motion-unfold) ease-(--bmo-ease-move)"
  >
    <div v-if="props.shown" class="flex shrink-0 items-center justify-end gap-2 overflow-hidden" :class="$slots.default ? 'w-14' : 'w-6'">
      <SortableHandle :index="props.index" />
      <slot />
    </div>
  </Transition>
</template>

<script setup lang="ts">
const props = defineProps<{ shown: boolean; index?: number }>();
</script>
