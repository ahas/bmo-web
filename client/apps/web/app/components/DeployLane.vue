<template>
  <!-- One deployment as one line of the popover (docs/web.md, 「Deployment in the title bar」): its unit, where it
       stands and its time over a bar of its stages. Pressed, it opens in place. -->
  <UCollapsible v-model:open="open">
    <button type="button" class="focus-inset flex w-full flex-col gap-2 px-4 py-3 text-start transition-colors hover:bg-elevated active:bg-accented">
      <span class="flex w-full min-w-0 items-center gap-2">
        <UIcon :name="head.icon" class="badge-ink size-4 shrink-0" :class="[TONES[head.tone], head.spin ? 'animate-spin' : '']" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate font-semibold text-highlighted">{{ run.unitName }}</span>
        <span class="badge-ink shrink-0 font-medium" :class="TONES[head.tone]">{{ head.words }}</span>
        <span class="shrink-0 tabular-nums text-muted">
          <RollingNumber v-if="run.phase === 'running'" :value="Math.floor(elapsed)" :text="spanClock($t, elapsed)" />
          <template v-else>{{ spanClock($t, elapsed) }}</template>
        </span>
      </span>
      <span v-if="cells.length > 0" class="flex h-2 w-full gap-1 ps-6" role="img" :aria-label="$t('deploy.label.track', { total: cells.length, at: reached })">
        <span v-for="cell in cells" :key="cell.stage" class="relative h-full min-w-2 basis-0 overflow-hidden rounded-full" :class="cellClass(cell)" :style="{ flexGrow: cell.length * 100 }">
          <span v-if="cell.fill !== null" class="absolute inset-y-0 start-0 bg-primary" :style="{ width: `${cell.fill * 100}%` }" />
        </span>
      </span>
    </button>

    <template #content>
      <div class="flex flex-col gap-3 pe-4 ps-10 pt-1 pb-3">
        <!-- Where and why a run that did not go through stopped, ahead of everything else. -->
        <div v-if="stopped !== null || serving !== null || run.why !== null" class="flex flex-col gap-1">
          <p v-if="stopped !== null" class="badge-ink font-semibold break-words text-error">{{ stopped }}</p>
          <p v-if="serving !== null">{{ $t(SERVING_WORDS[serving]) }}</p>
          <p v-if="run.why !== null" class="max-h-60 overflow-y-auto rounded-md bg-muted p-2 font-mono break-words whitespace-pre-wrap">{{ run.why }}</p>
        </div>
        <p v-if="run.end === 'unchanged'">{{ $t("deploy.label.contained_in", { live: (run.containedIn ?? "").slice(0, 7) }) }} · {{ $t("deploy.label.go_back") }}</p>

        <!-- The stages: those passed on one line, which opens to each with its time and steps; the one under way or
             stopped at, with its steps; the rollback; and those not reached on one line. The lists move their items
             only once the popover stands where it opens (docs/web.md, 「Floating things」). -->
        <component :is="settled ? MovingList : 'ol'" v-if="entries.length > 0" tag="ol" class="flex flex-col gap-2">
          <li v-for="entry in entries" :key="entry.key" class="min-w-0">
            <button
              v-if="entry.kind === 'passed'"
              type="button"
              class="focus-inset -mx-1 flex w-[calc(100%+0.5rem)] items-start gap-2 rounded-md px-1 text-start transition-colors hover:bg-elevated active:bg-accented"
              :aria-expanded="passedOpen"
              @click="passedOpen = !passedOpen"
            >
              <UIcon name="i-material-symbols-check" class="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />
              <span class="min-w-0 flex-1 break-words">{{ entry.words }}</span>
              <span class="shrink-0 tabular-nums text-muted">{{ spanClock($t, entry.seconds) }}</span>
              <UIcon :name="passedOpen ? 'i-material-symbols-expand-less-rounded' : 'i-material-symbols-expand-more-rounded'" class="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />
            </button>
            <div v-else-if="entry.kind === 'left'" class="flex items-start gap-2 text-muted">
              <UIcon name="i-material-symbols-radio-button-unchecked" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span class="min-w-0 flex-1 break-words">{{ entry.words }}</span>
              <span class="shrink-0 tabular-nums">{{ $t("deploy.label.left", { n: entry.count.toLocaleString() }) }}</span>
            </div>
            <div v-else class="flex flex-col gap-1" :class="entry.card">
              <div class="flex items-center gap-2">
                <UIcon :name="entry.mark.icon" class="size-4 shrink-0" :class="entry.mark.look" :aria-label="$t(entry.mark.words)" role="img" />
                <span class="min-w-0 flex-1 truncate" :class="entry.card === '' ? '' : 'font-semibold text-highlighted'">{{ stageLabel($t, entry.row.stage) }}</span>
                <span v-if="entry.row.seconds !== null" class="shrink-0 tabular-nums text-muted">
                  <RollingNumber v-if="entry.row.state === 'current'" :value="Math.floor(entry.row.seconds)" :text="spanClock($t, entry.row.seconds)" />
                  <template v-else>{{ spanClock($t, entry.row.seconds) }}</template>
                </span>
              </div>
              <component :is="settled ? MovingList : 'ul'" v-if="entry.row.steps.length > 0" class="flex flex-col gap-1 ps-6">
                <li v-for="one in entry.row.steps" :key="one.key" class="flex items-center gap-2" :class="one.code !== null ? 'text-error' : STEP_WORDS_TONES[one.state]">
                  <UIcon
                    :name="one.code !== null ? FAILED_ICON : STATE_ICONS[one.state]"
                    class="size-4 shrink-0"
                    :class="one.code === null ? STATE_LOOKS[one.state] : ''"
                    :aria-label="$t(one.code !== null ? 'deploy.label.state_failed' : STATE_WORDS[one.state])"
                    role="img"
                  />
                  <span class="min-w-0 flex-1 truncate">{{ stepLabel($t, one.step) }}</span>
                  <span v-if="one.code !== null" class="shrink-0 tabular-nums">{{ $t("deploy.label.exit_code", { code: one.code }) }}</span>
                  <span v-if="one.seconds !== null" class="shrink-0 tabular-nums">
                    <RollingNumber v-if="one.state === 'current'" :value="Math.floor(one.seconds)" :text="spanClock($t, one.seconds)" />
                    <template v-else>{{ spanClock($t, one.seconds) }}</template>
                  </span>
                </li>
              </component>
            </div>
          </li>
        </component>

        <DeployCarried :items="[]" :brings="run.brings" :commit="run.commit" :settled="settled" @leave="emit('leave')" />

        <!-- The run's own log, its unit's journal, read again every few seconds while the run goes. -->
        <div class="flex flex-col gap-1">
          <p class="font-medium text-highlighted">{{ $t("deploy.label.log") }}</p>
          <p v-if="logFailed" class="text-error">{{ $t("deploy.error.log_failed") }}</p>
          <ContentSkeleton v-else-if="log === null" :rows="3" listClass="flex flex-col gap-1" :label="$t('deploy.label.log')">
            <SkeletonLine width="w-full" />
          </ContentSkeleton>
          <EmptyState v-else-if="log.length === 0" :text="$t('deploy.message.log_empty')" />
          <div v-else ref="logBox" class="max-h-60 overflow-y-auto rounded-md bg-muted p-2 font-mono">
            <p v-for="(line, index) in log" :key="index" class="break-words whitespace-pre-wrap">{{ line.text }}</p>
          </div>
        </div>
      </div>
    </template>
  </UCollapsible>
</template>

<script setup lang="ts">
import { currentStage, failedRun, laneHead, stageLabel, stageSplit, stageTrack, stepLabel, stillServing, stoppedAt } from "~/domain/deploy";
import { spanClock } from "bmo-ui/app/domain/time";

import type { DeployStage } from "#shared/deploy-progress";
import type { DeployLogLine, DeployRunView } from "#shared/types";
import type { DeployTone, ProgressState, StageRow, TrackCell } from "~/domain/deploy";

// How often the run's log is read again while its line stands open.
const LOG_EVERY_MS = 3_000;

const props = defineProps<{
  run: DeployRunView;
  /** How long each stage of this unit last took. */
  seconds: Partial<Record<DeployStage, number>> | undefined;
  now: number;
  settled: boolean;
}>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ leave: [] }>();

const { t } = useI18n();
const MovingList = resolveComponent("MovingList");

const head = computed(() => laneHead(t, props.run));
// How long the run has gone on, or took.
const elapsed = computed(() => Math.max(0, ((props.run.phase === "running" ? props.now : (props.run.endedAt ?? props.now)) - props.run.startedAt) / 1000));
const cells = computed(() => stageTrack(props.run, props.seconds, props.now));
const reached = computed(() => cells.value.filter((cell) => cell.state !== "ahead").length);
const split = computed(() => stageSplit(props.run, props.now));
const stopped = computed(() => (failedRun(props.run) ? stoppedAt(t, props.run) : null));
const serving = computed(() => stillServing(props.run));

const SERVING_WORDS = {
  "rolled-back": "deploy.label.serving_rolled_back",
  untouched: "deploy.label.serving_untouched"
};

const TONES: Record<DeployTone, string> = {
  neutral: "text-muted",
  primary: "text-primary",
  warning: "text-warning",
  success: "text-success",
  error: "text-error",
  info: "text-info"
};

// A cell of the bar: passed in the accent, or in the success colour once the whole run is live; where it stopped, in the
// error colour, or quiet where nothing failed; under way by how long the stage last took, or blinking where unknown.
function cellClass(cell: TrackCell): string {
  if (cell.state === "done") return props.run.end === "live" ? "bg-success" : "bg-primary";
  if (cell.state === "failed") return props.run.end === "withdrawn" ? "bg-inverted/40" : "bg-error";
  if (cell.state === "current") return cell.fill === null ? "animate-pulse bg-primary/40 motion-reduce:animate-none" : "bg-accented";

  return "bg-accented";
}

// How a stage or a step is marked by where it stands, and the words its mark is read by.
const FAILED_ICON = "i-material-symbols-close";

const STATE_ICONS: Record<ProgressState, string> = {
  done: "i-material-symbols-check",
  current: "i-material-symbols-progress-activity",
  ahead: "i-material-symbols-radio-button-unchecked"
};

const STATE_LOOKS: Record<ProgressState, string> = {
  done: "text-muted",
  current: "animate-spin text-primary",
  ahead: "text-muted"
};

const STATE_WORDS: Record<ProgressState, string> = {
  done: "deploy.label.state_done",
  current: "deploy.label.state_current",
  ahead: "deploy.label.state_ahead"
};

// A step's words: the one under way in the body's own colour, an ended one a step quieter, one still to
// come quieter again, at the quietest step that still reads at 4.5:1.
const STEP_WORDS_TONES: Record<ProgressState, string> = {
  done: "text-toned",
  current: "",
  ahead: "text-muted"
};

interface StageMark {
  icon: string;
  look: string;
  words: string;
}

// The mark of a stage's row. The stage a run stopped at reads as passed by its row's own state, so it is marked by how
// the run ended, or by the rollback going on after it.
function markOf(row: StageRow): StageMark {
  const { run } = props;

  if (row === split.value.focus) {
    if (failedRun(run) || (run.end === null && split.value.rollback !== null)) return { icon: FAILED_ICON, look: "text-error", words: "deploy.label.state_failed" };
    if (run.end === "withdrawn") return { icon: "i-material-symbols-stop-circle-outline", look: "text-muted", words: "deploy.status.withdrawn" };
  }

  return { icon: STATE_ICONS[row.state], look: STATE_LOOKS[row.state], words: STATE_WORDS[row.state] };
}

type Entry =
  | { key: string; kind: "passed"; words: string; seconds: number }
  | { key: string; kind: "stage"; row: StageRow; card: string; mark: StageMark }
  | { key: string; kind: "left"; words: string; count: number };

// Whether the line of the passed stages stands opened to each of them.
const passedOpen = ref(false);

const entries = computed<Entry[]>(() => {
  const { passed, focus, rollback, left } = split.value;
  const stageEntry = (row: StageRow, card = ""): Entry => ({ key: row.key, kind: "stage", row, card, mark: markOf(row) });
  const whole = props.run.end === "live" || props.run.end === "unchanged";
  const summary: Entry[] = passed.length === 0 ? [] : [{
    key: "passed",
    kind: "passed",
    words: whole ? t("deploy.label.all_done", { n: passed.length.toLocaleString() }) : passed.map((row) => stageLabel(t, row.stage)).join(", "),
    seconds: passed.reduce((sum, row) => sum + (row.seconds ?? 0), 0)
  }];
  const edge = failedRun(props.run) ? "border-error/55" : props.run.phase === "running" ? "border-primary/55 bg-primary/7" : "border-default";

  return [
    ...summary,
    ...(passedOpen.value ? passed.map((row) => stageEntry(row, "")) : []),
    ...(focus === null ? [] : [stageEntry(focus, `rounded-lg border p-3 ${edge}`)]),
    ...(rollback === null ? [] : [stageEntry(rollback)]),
    ...(left.length === 0 ? [] : [{ key: "left", kind: "left" as const, words: left.map((stage) => stageLabel(t, stage)).join(", "), count: left.length }])
  ];
});

// The log, read as the line opens and again every few seconds while the run goes on. Its box follows the newest line
// unless the reader has scrolled up from it.
const log = ref<DeployLogLine[] | null>(null);
const logFailed = ref(false);
const logBox = ref<HTMLElement | null>(null);
let reading: ReturnType<typeof setInterval> | null = null;

async function readLog(): Promise<void> {
  const box = logBox.value;
  const atEnd = box === null || box.scrollHeight - box.scrollTop - box.clientHeight < 8;
  const unit = props.run.unitName;

  try {
    log.value = await $fetch<DeployLogLine[]>("/api/deploy/log", { query: unit === null ? {} : { unit } });
    logFailed.value = false;
  } catch {
    logFailed.value = true;
  }

  if (atEnd) {
    await nextTick();
    logBox.value?.scrollTo({ top: logBox.value.scrollHeight });
  }
}

// The box comes into being only once the first lines have landed, after the read that would have
// scrolled it, so it opens on its newest line here.
watch(logBox, (box) => {
  box?.scrollTo({ top: box.scrollHeight });
});

function stopReading(): void {
  if (reading !== null) clearInterval(reading);
  reading = null;
}

watch(
  [open, () => props.run.phase, () => currentStage(props.run)],
  ([opened, phase]) => {
    stopReading();

    if (!opened) return;

    void readLog();

    if (phase === "running") reading = setInterval(() => void readLog(), LOG_EVERY_MS);
  },
  { immediate: true }
);

onScopeDispose(stopReading);
</script>
