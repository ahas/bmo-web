<template>
  <!-- What stands beside the item's state (docs/web.md, the TODO modal): how long its work has taken, when it ended,
       whom it runs on, its model and its repository, each a mark and its value with the name in the mark's tooltip.
       An ended item keeps the time, the end and the repository; its agent and model stand behind the details button,
       as the model of a narrow window does. -->
  <dl class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-muted tabular-nums" data-item-head-facts>
    <div v-if="figures.time !== null" class="flex items-center gap-1">
      <dt class="sr-only">{{ timeName }}</dt>
      <HintTip as="dd" :text="timeName" class="flex items-center gap-1">
        <UIcon name="i-material-symbols-timer-outline" class="size-4 shrink-0" />
        <RollingNumber v-if="figures.time.value !== null" :value="figures.time.value" :text="figures.time.text!" />
        <span v-else-if="figures.time.text !== null">{{ figures.time.text }}</span>
        <SkeletonStatus v-else as="span" class="flex h-5 items-center" :label="$t('common.status.loading')">
          <SkeletonBar class="h-4 w-14" />
        </SkeletonStatus>
      </HintTip>
    </div>

    <div v-if="figures.done !== null" class="flex items-center gap-1">
      <dt class="sr-only">{{ $t("todo.label.state_done") }}</dt>
      <HintTip as="dd" :text="$t('todo.label.state_done')" class="flex items-center gap-1">
        <UIcon name="i-material-symbols-event-available-outline" class="size-4 shrink-0" />
        <span>{{ figures.done }}</span>
      </HintTip>
    </div>

    <div v-if="!props.item.done" class="flex min-w-0 items-center gap-1">
      <dt class="sr-only">{{ $t("todo.label.field_agent") }}</dt>
      <dd class="flex min-w-0 items-center gap-1">
        <HintTip :text="$t('todo.label.field_agent')" class="flex shrink-0">
          <UIcon name="i-material-symbols-smart-toy-outline" class="size-4" />
        </HintTip>
        <ItemAgentChip :item="props.item" :editable="props.item.mergedInto === null" :busy="props.agentBusy" @pick="(assignment: ItemAssignment) => emit('agent', assignment)" />
      </dd>
    </div>

    <div v-if="!props.item.done && props.wide && model !== null" class="flex min-w-0 items-center gap-1">
      <dt class="sr-only">{{ $t("todo.label.field_model") }}</dt>
      <HintTip as="dd" :text="modelTip" class="flex min-w-0 items-center gap-1">
        <UIcon name="i-material-symbols-neurology-outline" class="size-4 shrink-0" />
        <span class="truncate">{{ model }}</span>
      </HintTip>
    </div>

    <div v-if="props.repository !== null" class="flex min-w-0 items-center gap-1">
      <dt class="sr-only">{{ $t("todo.label.field_worker") }}</dt>
      <HintTip as="dd" :text="$t('todo.label.field_worker')" class="flex min-w-0 items-center gap-1">
        <UIcon name="i-material-symbols-folder-outline" class="size-4 shrink-0" />
        <span class="min-w-0 wrap-anywhere">{{ props.repository }}</span>
      </HintTip>
    </div>
  </dl>
</template>

<script setup lang="ts">
import { headFigures } from "~/domain/item-head";
import { useTodoClock } from "~/domain/todo-clock";
import { itemModel, itemModelTip } from "~/domain/todos";

import type { ItemAssignment } from "~/domain/item-assignment";
import type { HeadFiguresInput } from "~/domain/item-head";
import type { TodoItem } from "#shared/types";

interface Props {
  item: TodoItem;
  // What the figures are read from, without the clock, which this part reads itself.
  runs: Omit<HeadFiguresInput, "now">;
  // The repository's name as its chooser shows it; null where the item has none to say.
  repository: string | null;
  // Whether the window has room for the model here.
  wide: boolean;
  agentBusy: boolean;
}

const props = defineProps<Props>();
const emit = defineEmits<{ agent: [assignment: ItemAssignment] }>();

const { t } = useI18n();
const clock = useTodoClock();
const figures = computed(() => headFigures(t, { ...props.runs, now: clock.value }));
const timeName = computed(() => ((figures.value.time?.value ?? null) !== null ? t("todo.label.task_running") : t("todo.label.head_worked")));
// The item as its runs read it names the road its last job took.
const model = computed(() => itemModel(props.runs.item));
const modelTip = computed(() => [t("todo.label.field_model"), itemModelTip(t, props.runs.item)].filter((part) => part !== null).join(" · "));
</script>
