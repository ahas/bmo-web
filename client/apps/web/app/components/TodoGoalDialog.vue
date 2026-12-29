<template>
  <!-- A goal set or changed (docs/web.md, the TODO panel's section): what it is, why it stands, when it is due, and
       which repositories it concerns. Its state is not part of it: that is set on the goal itself. -->
  <SettingsDialog v-model:open="open" :title="$t(props.goal === null ? 'goal.action.new' : 'common.action.edit')" :dirty="changes">
    <UFormField :label="$t('goal.label.title')" required>
      <UInput v-model="title" class="w-full" :maxlength="200" />
    </UFormField>
    <UFormField :label="$t('goal.label.why')">
      <GrowingTextarea v-model="why" class="w-full" :rows="2" />
    </UFormField>
    <UFormField :label="$t('goal.label.due')" :help="$t('goal.message.due_hint')" :ui="{ help: PROSE }">
      <UInput v-model="due" type="date" class="w-full" :aria-label="$t('goal.label.due')" />
    </UFormField>
    <UFormField :label="$t('goal.label.repositories')" :help="$t('goal.message.repositories_hint')" :ui="{ help: PROSE }">
      <p v-if="unread !== ''" role="alert" class="py-2 text-sm text-error" :class="PROSE">{{ unread }}</p>
      <div v-else-if="held === null" class="flex flex-col gap-2 py-2">
        <SkeletonBar class="h-5 w-1/3" />
        <SkeletonBar class="h-5 w-1/4" />
      </div>
      <p v-else-if="held.length === 0" class="py-2 text-center text-sm text-muted" :class="PROSE">{{ $t("goal.message.no_repositories") }}</p>
      <div v-else class="flex flex-col gap-1 py-2">
        <UCheckbox v-for="repository in held" :key="repository" v-model="chosen" :value="repository" :label="repository" />
      </div>
    </UFormField>

    <template #footer>
      <UButton :label="$t(props.goal === null ? 'goal.action.new' : 'common.action.save')" :disabled="!savable" :loading="saving" @click="save" />
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
import { useOpenedWith } from "bmo-ui/app/domain/form-save";
import { useIsland } from "bmo-ui/app/domain/island";

import { refusalOf, refusalText } from "~/domain/refusal";

import type { PanelGoal, TodoGoalApi } from "~/domain/todo-goals";

const PROSE = "break-keep [overflow-wrap:anywhere]";

const props = defineProps<{ api: TodoGoalApi; goal: PanelGoal | null }>();

const open = defineModel<boolean>("open", { default: false });

const emit = defineEmits<{ saved: [goal: PanelGoal] }>();

const { t } = useI18n();
const island = useIsland(t);

const title = ref("");
const why = ref("");
const due = ref("");
const chosen = ref<string[]>([]);
const held = ref<string[] | null>(null);
// Why the repositories to choose from could not be read.
const unread = ref("");
const saving = ref(false);

const changes = useOpenedWith(
  () => ({ title: title.value, why: why.value, due: due.value, chosen: [...chosen.value].sort().join(",") }),
  { open }
);

// The save stands only while the form holds something the record does not already have, and a title to save with.
const savable = computed(() => title.value.trim().length > 0 && changes.dirty.value);

// The due day is kept as the moment the reader's day begins, so a goal due today reads as due today.
function momentOf(day: string): number | null {
  if (day === "") return null;

  const made = new Date(`${day}T00:00:00`).getTime();

  return Number.isNaN(made) ? null : made;
}

function dayOf(moment: number | null): string {
  if (moment === null) return "";

  const day = new Date(moment);
  const month = `${day.getMonth() + 1}`.padStart(2, "0");
  const date = `${day.getDate()}`.padStart(2, "0");

  return `${day.getFullYear()}-${month}-${date}`;
}

function said(error: unknown): string {
  return refusalText(refusalOf(error), {}, t, t("goal.error.failed"));
}

watch(open, async (now) => {
  if (!now) return;

  title.value = props.goal?.title ?? "";
  why.value = props.goal?.why ?? "";
  due.value = dayOf(props.goal?.dueAt ?? null);
  chosen.value = [...(props.goal?.repositories ?? [])];
  unread.value = "";
  try {
    held.value = await props.api.repositories();
  } catch (error) {
    unread.value = said(error);
  }
});

async function save(): Promise<void> {
  saving.value = true;

  // An empty choice of repositories is the goal's own: it then concerns every one.
  const fields = { title: title.value.trim(), why: why.value.trim(), dueAt: momentOf(due.value), repositories: chosen.value };

  try {
    const saved = props.goal === null ? await props.api.create(fields) : await props.api.change(props.goal.id, fields);

    open.value = false;
    emit("saved", saved);
  } catch (error) {
    island.fail(error, said(error));
  } finally {
    saving.value = false;
  }
}
</script>
