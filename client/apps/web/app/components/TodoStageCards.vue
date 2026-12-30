<template>
  <!-- The stages of the item's newest job as cards, each pressed for its log, and after them the deployment while the
       item waits on it (docs/web.md, the TODO modal). -->
  <section v-if="props.pending || props.failed || props.stages.length > 0 || deploy !== null" class="@container min-w-0" :aria-label="$t('agents.title.work_stages')">
    <div v-if="props.failed" class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm text-error">{{ $t("agents.error.job_stages_failed") }}</p>
      <UButton size="sm" color="neutral" variant="subtle" @click="emit('reread')" :loading="props.asking">{{ $t("common.action.refresh") }}</UButton>
    </div>

    <ol class="grid grid-cols-2 gap-2 @lg:auto-cols-fr @lg:grid-flow-col @lg:grid-cols-none">
      <template v-if="props.pending">
        <li v-for="one in 4" :key="one" class="rounded-lg border border-default px-3 py-2" aria-hidden="true">
          <USkeleton class="my-0.5 h-4 w-16" />
          <USkeleton class="my-0.5 h-4 w-12" />
        </li>
      </template>

      <li v-for="card in cards" :key="card.n" class="min-w-0">
        <button
          type="button"
          class="flex h-full w-full min-w-0 flex-col rounded-lg border px-3 py-2 text-start text-sm transition-colors hover:bg-elevated active:bg-accented"
          :class="card.state === 'running' ? 'border-primary/55 bg-primary/7' : 'border-default'"
          @click="emit('open', card.n)"
        >
          <span class="flex min-w-0 items-center gap-2">
            <UIcon
              :name="stepLook(card.state).icon"
              class="size-4 shrink-0"
              :class="[stepLook(card.state).tone, stepLook(card.state).spins ? 'animate-spin motion-reduce:animate-none' : '']"
              :aria-label="card.stateLabel"
            />
            <span class="min-w-0 truncate font-medium" :class="card.state === 'pending' ? 'text-muted' : 'text-highlighted'">{{ card.name }}</span>
          </span>
          <span class="text-muted tabular-nums">{{ card.time }}</span>
        </button>
      </li>

      <li v-if="deploy !== null" class="min-w-0 rounded-lg border border-primary/55 bg-primary/7 px-3 py-2 text-sm">
        <p class="flex min-w-0 items-center gap-2">
          <UIcon name="i-material-symbols-rocket-launch-outline" class="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span class="min-w-0 truncate font-medium text-highlighted">{{ $t("deploy.label.title") }}</span>
        </p>
        <p class="break-words text-muted">{{ deploy }}</p>
      </li>
    </ol>
  </section>
</template>

<script setup lang="ts">
import { waitsForDeploy } from "#shared/item-place";
import { elapsedText } from "bmo-ui/app/domain/time";
import { jobStageSteps } from "~/domain/job-stages";
import { stageNameText } from "~/domain/stage-kind";
import { stepLook } from "~/domain/stepper";
import { stateLabel } from "~/domain/todos";

import type { JobStage, TodoItem } from "#shared/types";

// `sinceRead` is how many seconds the clock has moved since the stages were read, so a running stage's time moves.
const props = defineProps<{ item: TodoItem; stages: readonly JobStage[]; sinceRead: number; pending: boolean; failed: boolean; asking: boolean }>();
const emit = defineEmits<{ open: [stage: number]; reread: [] }>();
const { t } = useI18n();

const deploy = computed(() => (waitsForDeploy(props.item.place.state) ? stateLabel(t, props.item) : null));

const cards = computed(() =>
  jobStageSteps(t, props.stages, props.sinceRead).map((step, at) => ({
    n: props.stages[at]!.n,
    name: stageNameText(t, props.stages[at]!.seat),
    state: step.state,
    stateLabel: step.stateLabel,
    time: step.state === "pending" ? t("deploy.label.state_ahead") : step.seconds === null ? step.stateLabel : elapsedText(t, step.seconds)
  }))
);
</script>
