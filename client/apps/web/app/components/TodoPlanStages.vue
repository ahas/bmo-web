<template>
  <!-- The figures of every run that carried the item, and the plan its latest job laid out of its own on the console's
       one stepper, folded under its title (docs/web.md, the TODO modal). -->
  <div v-if="props.figures !== '' || props.stages.length > 0" class="flex min-w-0 flex-col gap-2">
    <p v-if="props.figures !== ''" class="text-sm text-muted tabular-nums">{{ props.figures }}</p>

    <UCollapsible v-if="props.stages.length > 0" v-model:open="unfolded">
      <button type="button" class="flex w-full items-center justify-between gap-2 rounded-md text-start text-sm font-medium transition-colors hover:bg-elevated active:bg-accented">
        <span>{{ $t("todo.title.coworkers") }}</span>
        <UIcon name="i-material-symbols-keyboard-arrow-down" class="size-4 shrink-0 text-muted" :class="unfolded ? 'rotate-180' : ''" aria-hidden="true" />
      </button>

      <template #content>
        <StageStepper class="mt-2" :stages="props.stages" :label="$t('todo.title.coworkers')" />
      </template>
    </UCollapsible>
  </div>
</template>

<script setup lang="ts">
import type { Stage } from "~/domain/stepper";

const props = defineProps<{ figures: string; stages: readonly Stage[] }>();
const unfolded = ref(false);
</script>
