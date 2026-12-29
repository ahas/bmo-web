<template>
  <!-- Everything of the item's upper part that is not always shown (docs/web.md, the TODO modal), behind one button:
       who asked and who approved, the figures of its runs, the agent and model where the line beside the state does not
       carry them, its priority and its repository, which is changed here. A narrow window's button is its mark alone. -->
  <UPopover :content="{ align: 'end' }" :ui="{ content: 'w-[300px] max-w-[calc(100vw-1rem)] max-h-(--reka-popover-content-available-height) overflow-y-auto px-4 py-3' }">
    <UTooltip :text="$t('todo.aria.item_details')" :disabled="props.wide">
      <UButton
        class="shrink-0"
        size="sm"
        color="neutral"
        variant="ghost"
        icon="i-material-symbols-info-outline"
        :label="props.wide ? $t('todo.action.details') : undefined"
        :aria-label="$t('todo.aria.item_details')"
        data-item-head-details
      />
    </UTooltip>

    <template #content>
      <dl class="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 text-sm tabular-nums">
        <template v-for="cell in props.approval" :key="cell.key">
          <dt class="text-muted">{{ cell.label }}</dt>
          <dd class="flex min-w-0 flex-col gap-1">
            <SkeletonStatus v-if="cell.who === null" as="span" class="flex h-5 items-center" :label="$t('common.status.loading')">
              <SkeletonBar class="h-4 w-32" />
            </SkeletonStatus>
            <HintTip v-else :text="cell.tip ?? undefined" :disabled="cell.tip === null" class="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span class="min-w-0 break-words" :class="TONES[cell.tone]">{{ cell.who }}</span>
              <span v-if="cell.at !== null" class="text-muted">{{ formatDayClock(cell.at) }}</span>
            </HintTip>
            <!-- The approval line stands on what was read; where the approvals could not be read it says so here. -->
            <div v-if="cell.key === 'approve' && props.failure !== null" class="flex flex-wrap items-center gap-2">
              <p class="text-error">{{ props.failure }}</p>
              <UButton size="sm" color="neutral" variant="subtle" @click="emit('retry')">{{ $t("common.action.refresh") }}</UButton>
            </div>
          </dd>
        </template>

        <template v-for="row in figures.rows" :key="row.key">
          <dt class="text-muted">{{ row.label }}</dt>
          <dd class="min-w-0 break-words text-highlighted">
            <SkeletonStatus v-if="row.value === null" as="span" class="flex h-5 items-center" :label="$t('common.status.loading')">
              <SkeletonBar class="h-4 w-24" />
            </SkeletonStatus>
            <template v-else>
              <RollingNumber v-if="row.number !== null" :value="row.number" :text="row.value" />
              <span v-else>{{ row.value }}</span>
              <span v-if="row.aside !== null" class="ms-1 text-muted">{{ row.aside }}</span>
            </template>
          </dd>
        </template>

        <template v-if="props.item.done">
          <dt class="text-muted">{{ $t("todo.label.field_agent") }}</dt>
          <dd class="min-w-0"><ItemAgentChip :item="props.item" :editable="false" /></dd>
        </template>

        <template v-if="props.item.done || !props.wide || model === null">
          <dt class="text-muted">{{ $t("todo.label.field_model") }}</dt>
          <HintTip as="dd" :text="modelTip ?? undefined" :disabled="modelTip === null" class="min-w-0 break-words" :class="model === null ? 'text-muted' : 'text-highlighted'">
            {{ model ?? $t("todo.label.model_unnamed") }}
          </HintTip>
        </template>

        <template v-if="!props.item.done">
          <dt class="text-muted">{{ $t("todo.label.priority") }}</dt>
          <dd class="text-highlighted">{{ countText(props.item.priority) }}</dd>
        </template>

        <!-- Which worker is to do it: an assignment the queue reads to decide whose turn the item is, the job launched
             on the worker it names, and no assignment host work, in an empty work folder. A long name wraps. -->
        <template v-if="!props.item.done">
          <dt class="self-center text-muted">{{ $t("todo.label.field_worker") }}</dt>
          <HintTip as="dd" :text="props.workerPath || undefined" :disabled="props.workerPath === ''" press class="min-w-0">
            <ChoiceSelect
              :content="{ align: 'start' }"
              :model-value="props.item.worker ?? props.unassigned"
              :items="props.workerOptions"
              value-key="value"
              class="max-w-full"
              size="sm"
              :aria-label="$t('todo.aria.item_worker')"
              :ui="{ value: 'whitespace-normal break-keep wrap-anywhere text-start' }"
              :loading="props.workerBusy"
              @update:model-value="(chosen: unknown) => emit('worker', chosen as string)"
            />
          </HintTip>
        </template>
        <template v-else-if="props.repository !== null">
          <dt class="text-muted">{{ $t("todo.label.field_worker") }}</dt>
          <dd class="min-w-0 wrap-anywhere text-highlighted">{{ props.repository }}</dd>
        </template>
      </dl>
    </template>
  </UPopover>
</template>

<script setup lang="ts">
import { formatDayClock } from "bmo-ui/app/domain/time";

import { headFigures } from "~/domain/item-head";
import { countText } from "~/domain/numbers";
import { useTodoClock } from "~/domain/todo-clock";
import { itemModel, itemModelTip } from "~/domain/todos";

import type { HeadFiguresInput } from "~/domain/item-head";
import type { ApprovalCell } from "~/domain/todos";
import type { TodoItem } from "#shared/types";

interface Props {
  item: TodoItem;
  // What the figures are read from, without the clock, which this part reads itself.
  runs: Omit<HeadFiguresInput, "now">;
  approval: readonly ApprovalCell[];
  // Why the approvals could not be read; null where they were.
  failure: string | null;
  // Whether the window is wide, which is when the line beside the state carries the model.
  wide: boolean;
  // The repository's name as the head says it; null where the item has none to say.
  repository: string | null;
  workerOptions: { label: string; value: string }[];
  // What the worker's select stands on for an item nobody has assigned.
  unassigned: string;
  // Where the chosen worker does its work, the one thing its name does not tell.
  workerPath: string;
  workerBusy: boolean;
}

const props = defineProps<Props>();
const emit = defineEmits<{ worker: [chosen: string]; retry: [] }>();

const { t } = useI18n();
const clock = useTodoClock();
const figures = computed(() => headFigures(t, { ...props.runs, now: clock.value }));
const model = computed(() => itemModel(props.runs.item));
const modelTip = computed(() => itemModelTip(t, props.runs.item));

// The recommendation wears its own colour, as the approval record draws it, so it is never read as an approval; an
// approval still awaited stands in the warning colour.
const TONES: Record<ApprovalCell["tone"], string> = {
  given: "text-highlighted",
  recommended: "badge-ink text-info",
  awaiting: "text-warning",
  quiet: "text-muted"
};
</script>
