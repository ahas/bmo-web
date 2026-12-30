<template>
  <!-- Every job that carried the item, newest first, in whatever state the item stands, each pressed for its own log,
       over them the stages of the newest one, both for the
       administrator alone (docs/web.md, the TODO modal's job record). Folded, and not there where no job carried it. -->
  <section v-if="props.jobs?.length !== 0" class="min-w-0 rounded-md border border-default p-3" :aria-label="$t('todo.title.job_record')">
    <UCollapsible v-model:open="unfolded">
      <button type="button" class="flex w-full items-center justify-between gap-2 rounded-md text-start text-sm font-medium transition-colors hover:bg-elevated active:bg-accented">
        <span>{{ $t("todo.title.job_record") }}</span>
        <UIcon name="i-material-symbols-keyboard-arrow-down" class="size-4 shrink-0 text-muted" :class="unfolded ? 'rotate-180' : ''" aria-hidden="true" />
      </button>

      <template #content>
        <div v-if="standsStages" class="mt-2 flex min-w-0 flex-col gap-1">
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <h3 class="min-w-0 truncate text-sm font-medium text-muted">{{ $t("agents.title.work_stages") }}</h3>
            <div class="ms-auto flex shrink-0 items-center gap-2">
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-material-symbols-bar-chart"
                :label="$t('agents.action.stage_statistics')"
                @click="statisticsOpen = true"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="subtle"
                icon="i-material-symbols-format-list-bulleted"
                :label="$t('agents.action.full_log')"
                @click="emit('open', newest!)"
              />
            </div>
          </div>
          <div v-if="props.stagesFailed" class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-sm text-error">{{ $t("agents.error.job_stages_failed") }}</p>
            <UButton size="sm" color="neutral" variant="subtle" :loading="props.stagesAsking" @click="emit('reread')">{{ $t("common.action.refresh") }}</UButton>
          </div>
          <div v-if="props.stagesPending" class="flex flex-col gap-1">
            <ProgressStepSkeleton v-for="one in 3" :key="one" detail />
          </div>
          <StageStepper v-else-if="steps.length > 0" :stages="steps" :label="$t('agents.title.work_stages')" @open="openStage" />
        </div>

        <div v-if="props.jobs === undefined" class="mt-2 flex flex-col" aria-hidden="true">
          <div class="flex items-center gap-2 px-2.5 py-1.5">
            <USkeleton class="size-5 shrink-0 rounded-full" />
            <span class="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-2">
              <USkeleton class="my-0.5 h-4 w-32 sm:flex-none" />
              <USkeleton class="my-0.5 h-4 w-48 sm:ms-auto" />
            </span>
          </div>
        </div>

        <ul v-else-if="props.jobs !== null" class="mt-2 flex flex-col">
          <li v-for="one in props.jobs" :key="one.job">
            <UTooltip :text="`${one.run} · ${one.agent}`">
              <component
                :is="administrator ? UButton : 'div'"
                v-bind="administrator ? { color: 'neutral', variant: 'ghost', block: true, 'aria-label': `${$t('todo.action.job_log')} ${one.run}`, onClick: () => emit('open', one) } : {}"
                class="flex justify-start gap-2 px-2.5 py-1.5 text-start text-sm font-normal"
              >
                <UIcon :name="stateMark(one.state).icon" :class="['size-5 shrink-0', stateMark(one.state).tone]" :aria-label="stateWord(one.state)" />
                <!-- Where the row is too narrow for both, the time stands under the name rather than cutting it. -->
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-2">
                    <span class="min-w-0 truncate sm:flex-1">
                      <span class="text-highlighted tabular-nums">{{ one.run }}</span>
                      <span v-if="agentWords(one.agent) !== null" class="text-muted"> · {{ agentWords(one.agent) }}</span>
                    </span>
                    <span class="shrink-0 text-muted tabular-nums">{{ formatStamp(one.startedAt) }} · {{ tookText(one) }}</span>
                  </span>
                  <span v-if="splitText(one) !== ''" class="text-muted tabular-nums sm:text-end">{{ splitText(one) }}</span>
                </span>
              </component>
            </UTooltip>
          </li>
        </ul>
      </template>
    </UCollapsible>

    <!-- A read that failed says so whether the record is folded or not. -->
    <div v-if="props.jobs === null" class="mt-2 flex flex-wrap items-center gap-2 text-sm">
      <p class="text-error">{{ $t("todo.status.unreadable") }}</p>
      <UButton size="sm" color="neutral" variant="subtle" :loading="props.reading" @click="emit('reread')">{{ $t("common.action.refresh") }}</UButton>
    </div>

    <LazyStageStatisticsDialog v-if="statisticsAsked" v-model:open="statisticsOpen" />
  </section>
</template>

<script setup lang="ts">
import { UButton } from "#components";
import { formatStamp, spanClock } from "bmo-ui/app/domain/time";
import { useAdministrator } from "~/domain/access";
import { readerAgentLabel } from "~/domain/agents";
import { jobStageSteps } from "~/domain/job-stages";
import { receivedWord } from "~/domain/received-word";
import { timeSplit } from "~/domain/stage-figures";

import type { ItemJob, JobStage } from "#shared/types";

// `jobs` is undefined while the first read is out, null where it could not be read, and the item's jobs otherwise.
// `now` is the clock of the dialog this stands in, in epoch seconds, so a running job's time moves with it. The stages
// are the newest job's, read by the dialog and shared with its stage cards.
const props = defineProps<{
  jobs: ItemJob[] | null | undefined;
  now: number;
  reading: boolean;
  stages: readonly JobStage[];
  stagesPending: boolean;
  stagesFailed: boolean;
  stagesAsking: boolean;
  stagesReadAt: number;
}>();
const emit = defineEmits<{ open: [job: ItemJob, stage?: number]; reread: [] }>();
const { t } = useI18n();
const administrator = useAdministrator();

// An older job is read through its log.
const newest = computed(() => props.jobs?.[0] ?? null);
const steps = computed(() => jobStageSteps(t, props.stages, Math.max(0, props.now - props.stagesReadAt)));
const standsStages = computed(() => props.stagesPending || props.stagesFailed || steps.value.length > 0);
const unfolded = ref(false);

function openStage(key: string): void {
  const n = Number(/^job-(\d+)$/.exec(key)?.[1]);

  if (newest.value !== null && Number.isFinite(n)) emit("open", newest.value, n);
}

// The stage time statistics, over every job: the dialog is built at its first opening and stays for its closing.
const statisticsOpen = ref(false);
const statisticsAsked = ref(false);

watch(statisticsOpen, (standing) => {
  if (standing) statisticsAsked.value = true;
});

// The agent a job ran on by its name on every screen, and for a member none where it has only its registration.
function agentWords(agent: string): string | null {
  return readerAgentLabel(t, agent, administrator.value);
}

// The word each state is read by, and the mark it wears: its icon and the icon's colour and turn. A
// state the agency answers that the console has no entry for wears a neutral mark and stands under the
// name the agency answered with, so a new state never takes the record — or the dialog holding it — down.
const STATE_WORDS: Record<ItemJob["state"], string> = {
  running: "todo.status.job_running",
  ended: "todo.status.job_ended",
  stopped: "todo.status.job_stopped"
};

const STATE_MARKS: Record<ItemJob["state"], { icon: string; tone: string }> = {
  running: { icon: "i-material-symbols-progress-activity", tone: "animate-spin text-primary" },
  ended: { icon: "i-material-symbols-check-circle-outline", tone: "text-success" },
  stopped: { icon: "i-material-symbols-stop-circle-outline", tone: "text-warning" }
};

const NEUTRAL_MARK = { icon: "i-material-symbols-help-outline", tone: "text-muted" };

function stateMark(state: ItemJob["state"]): { icon: string; tone: string } {
  return STATE_MARKS[state] ?? NEUTRAL_MARK;
}

function stateWord(state: ItemJob["state"]): string {
  return receivedWord(t, STATE_WORDS, state);
}

// How long it ran, or has run so far, or how it stands where its end is not known.
function tookText(one: ItemJob): string {
  if (one.finishedAt !== null) return spanClock(t, Math.max(0, one.finishedAt - one.startedAt));

  return one.state === "running" ? spanClock(t, Math.max(0, props.now - one.startedAt)) : stateWord(one.state);
}

function splitText(one: ItemJob): string {
  return timeSplit(t, one.worked, one.waited).join(" · ");
}
</script>
