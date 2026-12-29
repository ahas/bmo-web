<template>
  <!-- The goal an item moves to (docs/web.md, the TODO panel's section): the one it stands under is marked, and a
       press on another moves it there. -->
  <UModal v-model:open="open" :title="$t('goal.action.move')" :description="$t('goal.label.goal')" :ui="{ description: 'sr-only' }">
    <template #body>
      <ul class="flex flex-col gap-1">
        <li v-for="choice in choices" :key="choice.value ?? ''">
          <UButton
            color="neutral"
            variant="ghost"
            class="w-full justify-start text-start"
            :label="choice.label"
            :trailing-icon="choice.value === props.standing ? 'i-material-symbols-check' : undefined"
            :aria-current="choice.value === props.standing ? 'true' : undefined"
            @click="choose(choice.value)"
          />
        </li>
      </ul>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { goalName } from "~/domain/todo-goals";

import type { PanelGoal } from "~/domain/todo-goals";

const props = defineProps<{ goals: PanelGoal[]; standing: string | null }>();

const open = defineModel<boolean>("open", { default: false });

const emit = defineEmits<{ move: [goal: string | null] }>();

const { t } = useI18n();

const choices = computed(() => [
  ...props.goals.map((goal) => ({ value: goal.id as string | null, label: goalName(goal) })),
  { value: null, label: t("goal.label.none") }
]);

function choose(goal: string | null): void {
  open.value = false;

  if (goal !== props.standing) emit("move", goal);
}
</script>
