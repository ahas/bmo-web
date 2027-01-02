<!-- The reader's own tags: listed, added, changed and deleted (docs/web.md, the TODO panel's section). -->
<template>
  <SettingsDialog v-model:open="open" :title="$t('tag.action.manage')" :dirty="changes">
    <form v-if="editing !== null" :id="formId" class="flex min-w-0 flex-col gap-3" @submit.prevent="save">
      <UFormField :label="$t('common.label.name')" required>
        <UInput v-model="name" class="w-full" :maxlength="NAME_LIMIT" autofocus />
      </UFormField>
      <UFormField :label="$t('tag.label.description')">
        <UInput v-model="description" class="w-full" :maxlength="DESCRIPTION_LIMIT" />
      </UFormField>
      <UFormField :label="$t('tag.label.colour')">
        <ColourSwatches v-model="colour" :choices="FOLDER_COLOURS" :label="$t('tag.label.colour')" />
      </UFormField>
    </form>

    <div v-else class="flex min-w-0 flex-col gap-1">
      <ReadFailure :failure="read" :message="props.tags.failure.value" :reading="props.tags.reading.value" @retry="void props.tags.load()" />
      <EmptyState v-if="own.length === 0 && props.tags.failure.value === ''" :text="$t('tag.label.none')" />
      <ul class="flex flex-col gap-1">
        <li v-for="tag in own" :key="tag.id" class="flex min-w-0 items-center gap-1">
          <div class="flex min-w-0 flex-1 flex-col items-start gap-1">
            <TodoTagChip :tag="tag" />
            <p v-if="tag.description !== ''" class="text-sm break-words text-muted">{{ tag.description }}</p>
          </div>
          <UButton icon="i-material-symbols-edit-outline" color="neutral" variant="ghost" size="sm" :aria-label="`${$t('common.action.edit')} · ${tag.name}`" @click="edit(tag)" />
          <UButton icon="i-material-symbols-delete-outline" color="neutral" variant="ghost" size="sm" :aria-label="`${$t('common.action.delete')} · ${tag.name}`" @click="void remove(tag)" />
        </li>
      </ul>
    </div>

    <template #footer>
      <template v-if="editing !== null">
        <UButton :label="$t('common.action.cancel')" color="neutral" variant="ghost" @click="void leave()" />
        <UButton type="submit" :form="formId" :label="$t('common.action.save')" :disabled="!savable" :loading="saving" />
      </template>
      <UButton v-else icon="i-material-symbols-add" :label="$t('tag.action.new')" @click="edit(null)" />
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
import { useOpenedWith } from "bmo-ui/app/domain/form-save";
import { useIsland } from "bmo-ui/app/domain/island";

import { useReadFailure } from "~/domain/events";
import { useConfirm } from "~/domain/confirm";
import { refusalOf, refusalText } from "~/domain/refusal";
import { ownTagActs } from "~/domain/todo-tags";
import { FOLDER_COLOURS } from "#shared/sidebar-layout";

import type { TodoTags } from "~/domain/todo-tags";
import type { FolderColour } from "#shared/sidebar-layout";
import type { TodoTag } from "#shared/types";

const NAME_LIMIT = 40;
const DESCRIPTION_LIMIT = 500;

const props = defineProps<{ tags: TodoTags }>();

const open = defineModel<boolean>("open", { default: false });

const { t } = useI18n();
const island = useIsland(t);
const askFirst = useConfirm();
const formId = useId();

// The tag in the form: one of the list, "new" for a new one, null while the list stands.
const editing = ref<TodoTag | "new" | null>(null);
const name = ref("");
const description = ref("");
const colour = ref<FolderColour | null>("sky");
const saving = ref(false);

const own = computed(() => props.tags.line.value ?? []);
const read = useReadFailure({ failed: () => props.tags.failure.value !== "", reading: () => props.tags.reading.value, reread: () => void props.tags.load() });
const inForm = computed(() => open.value && editing.value !== null);
const changes = useOpenedWith(() => [name.value, description.value, colour.value], { open: inForm });
const savable = computed(() => name.value.trim() !== "" && changes.dirty.value);

watch(open, (now) => {
  if (now) editing.value = null;
});

function edit(tag: TodoTag | null): void {
  name.value = tag?.name ?? "";
  description.value = tag?.description ?? "";
  colour.value = tag?.color ?? "sky";
  editing.value = tag ?? "new";
}

// Back to the list, asking first where words would be thrown away.
async function leave(): Promise<void> {
  if (changes.dirty.value && !(await askFirst({ title: t("common.title.discard_changes"), confirm: t("common.action.discard") }))) return;

  editing.value = null;
}

function said(error: unknown): string {
  return refusalText(refusalOf(error), {}, t, t("tag.error.failed"));
}

async function save(): Promise<void> {
  const tag = editing.value;

  if (tag === null || colour.value === null || !savable.value) return;

  const fields = { name: name.value.trim(), description: description.value.trim(), color: colour.value };

  saving.value = true;
  try {
    await (tag === "new" ? ownTagActs.create(fields) : ownTagActs.change(tag.id, fields));
    await props.tags.load();
    editing.value = null;
  } catch (error) {
    island.fail(error, said(error));
  } finally {
    saving.value = false;
  }
}

async function remove(tag: TodoTag): Promise<void> {
  const sure = await askFirst({ title: t("tag.title.remove"), item: tag.name, effect: t("tag.message.remove_effect"), confirm: t("common.action.delete") });

  if (!sure) return;

  try {
    await ownTagActs.remove(tag.id);
    await props.tags.load();
  } catch (error) {
    island.fail(error, said(error));
  }
}
</script>
