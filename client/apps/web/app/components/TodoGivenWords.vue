<template>
  <!-- What the work was told: the item's brief, and the words each job that carried it was started on with the sentence
       its plan wrote for each stage (docs/web.md, the TODO modal). Folded, and read the first time it is unfolded. -->
  <section v-if="standing" class="min-w-0 rounded-md border border-default p-3" :aria-label="$t('todo.label.field_instruction')">
    <UCollapsible v-model:open="open">
      <button type="button" class="flex w-full items-center justify-between gap-2 rounded-md text-start text-sm font-medium transition-colors hover:bg-elevated active:bg-accented">
        <span>{{ $t("todo.label.field_instruction") }}</span>
        <UIcon name="i-material-symbols-keyboard-arrow-down" class="size-4 shrink-0 text-muted" :class="open ? 'rotate-180' : ''" aria-hidden="true" />
      </button>

      <template #content>
        <div class="mt-2 flex flex-col gap-4">
          <ContentSkeleton v-if="!props.textsReady && !props.itemFailed" :rows="1" listClass="flex flex-col gap-2">
            <div class="flex flex-col gap-2">
              <SkeletonLine width="w-24" />
              <SkeletonText :lines="2" size="sm" lastWidth="w-2/3" />
            </div>
          </ContentSkeleton>

          <div v-else-if="props.itemFailed" class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-sm text-error">{{ $t("todo.error.item_read_failed", { id: props.item.id }) }}</p>
            <UButton size="sm" color="neutral" variant="subtle" :loading="props.itemReading" @click="emit('retry')">{{ $t("common.action.refresh") }}</UButton>
          </div>

          <!-- The item's brief, the one text of a row raised before an item's own words were three; a row raised after
               carries none and stands no block for one. -->
          <div v-else-if="props.item.instruction.trim() !== ''" class="flex flex-col gap-1">
            <p class="text-sm font-medium text-muted">{{ $t("todo.title.brief") }}</p>
            <TranslatedText :text="props.item.instruction" />
          </div>

          <div v-if="props.jobs?.length !== 0" class="flex flex-col gap-2">
            <p class="text-sm font-medium text-muted">{{ $t("todo.title.job_instructions") }}</p>

            <div v-if="props.jobs === null || failed" class="flex flex-wrap items-center justify-between gap-2">
              <p class="text-sm text-error">{{ $t("todo.error.order_load_failed") }}</p>
              <UButton size="sm" color="neutral" variant="subtle" :loading="reading || props.runsReading" @click="retryOrder">{{ $t("common.action.refresh") }}</UButton>
            </div>

            <ContentSkeleton v-else-if="words === null" :rows="1" listClass="flex flex-col gap-2" :label="$t('todo.status.order_loading')">
              <div class="flex flex-col gap-2">
                <SkeletonLine width="w-24" />
                <SkeletonText :lines="2" size="sm" lastWidth="w-2/3" />
              </div>
            </ContentSkeleton>

            <EmptyState v-else-if="words.length === 0" :text="$t('todo.status.no_instructions')" />

            <article v-for="one in words" :key="one.job" class="rounded-md bg-elevated/40 p-3">
              <p class="flex flex-wrap items-center gap-x-2 text-sm">
                <span class="font-medium tabular-nums">#{{ one.job }}</span>
                <span v-if="one.agent !== ''" class="break-all text-muted">{{ one.agent }}</span>
                <span class="text-muted tabular-nums">{{ formatStamp(one.startedAt) }}</span>
              </p>

              <p v-if="one.prompt !== null" class="mt-1 text-sm break-words whitespace-pre-wrap text-highlighted">{{ one.prompt.text }}</p>

              <template v-if="one.prompt !== null && one.prompt.english !== null && one.prompt.english !== ''">
                <p class="mt-1 text-sm text-muted">{{ $t("todo.label.order_english") }}</p>
                <p class="font-mono text-sm break-words whitespace-pre-wrap text-highlighted">{{ one.prompt.english }}</p>
              </template>

              <ul v-if="one.stages.length > 0" class="mt-2 flex flex-col gap-1">
                <li v-for="stage in one.stages" :key="stage.n" class="flex min-w-0 gap-2">
                  <span class="shrink-0 pt-1 text-sm text-muted tabular-nums">{{ stage.n }}</span>
                  <TranslatedText :text="stage.label" class="min-w-0 flex-1" />
                </li>
              </ul>
            </article>
          </div>
        </div>
      </template>
    </UCollapsible>
  </section>
</template>

<script setup lang="ts">
import { formatStamp } from "bmo-ui/app/domain/time";

import type { ItemJob, JobPrompt, JobStages, TodoItem } from "#shared/types";

// `jobs` is undefined while the runs' first read is out and null where it could not be read. `textsReady` and the
// two beside it are the dialog's read of the item's long texts.
const props = defineProps<{
  item: TodoItem;
  textsReady: boolean;
  itemFailed: boolean;
  itemReading: boolean;
  jobs: ItemJob[] | null | undefined;
  runsReading: boolean;
}>();
const emit = defineEmits<{ retry: []; reread: [] }>();

// Nothing is told where the item carries no brief and no job ever carried it.
const standing = computed(() => !(props.textsReady && props.item.instruction.trim() === "" && props.jobs?.length === 0));

// One of the item's jobs: the words it was started on, and the sentence its plan wrote for each stage that left one.
interface OrderJob {
  job: number;
  agent: string;
  startedAt: number;
  prompt: JobPrompt | null;
  stages: { n: number; label: string }[];
}

const open = ref(false);
const read = ref<OrderJob[] | null>(null);
const reading = ref(false);
const failed = ref(false);
let generation = 0;

// A job started on no prompt, or whose plan wrote no sentence, stands nowhere.
const words = computed(() => read.value?.filter((one) => (one.prompt !== null && one.prompt.text.trim() !== "") || one.stages.length > 0) ?? null);

async function readOrder(): Promise<void> {
  const jobs = props.jobs;

  if (jobs === null || jobs === undefined) return;

  const mine = ++generation;

  reading.value = true;

  const answers = await Promise.all(
    jobs.map(async (one): Promise<OrderJob | null> => {
      try {
        const [prompted, staged] = await Promise.all([
          $fetch<{ prompt: JobPrompt | null }>(`/api/agents/${encodeURIComponent(one.agent)}/job-prompt`, { query: { job: one.job } }),
          $fetch<JobStages>(`/api/jobs/${one.job}/stages`)
        ]);

        return {
          job: one.job,
          agent: one.agent,
          startedAt: one.startedAt,
          prompt: prompted.prompt,
          stages: staged.stages.flatMap((stage) => (stage.label === null || stage.label.trim() === "" ? [] : [{ n: stage.n, label: stage.label.trim() }]))
        };
      } catch {
        return null;
      }
    })
  );

  if (mine !== generation) return;

  reading.value = false;
  failed.value = answers.some((one) => one === null);
  read.value = answers.filter((one): one is OrderJob => one !== null);
}

// A failed read of the runs is the dialog's to make again; a failed read of the words is this section's.
function retryOrder(): void {
  if (props.jobs === null) emit("reread");
  else void readOrder();
}

watch(
  () => props.item.id,
  () => {
    generation++;
    open.value = false;
    read.value = null;
    reading.value = false;
    failed.value = false;
  }
);

// Watched as whether there is a list rather than the list, which is a new one at every poll of the runs.
watch([open, () => Array.isArray(props.jobs)], ([unfolded, listed]) => {
  if (unfolded && listed && read.value === null && !reading.value) void readOrder();
});
</script>
