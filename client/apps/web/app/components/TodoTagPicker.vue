<!-- The tags put on one item, ticked in its list and saved together (docs/web.md, the TODO panel's section). -->
<template>
  <!-- Mounted afresh at each opening, so it stands over the item window it is opened from. -->
  <SettingsDialog :key="openings" v-model:open="open" :title="$t('tag.label.tag')" :description="props.item?.title" :dirty="changes">
    <form :id="formId" class="flex min-w-0 flex-col gap-2" @submit.prevent="save">
      <UCheckbox
        v-for="tag in choices"
        :key="tag.id"
        :model-value="chosen.includes(tag.id)"
        :ui="{ wrapper: 'min-w-0 flex-1', label: 'flex min-w-0' }"
        @update:model-value="(on) => tick(tag.id, on === true)"
      >
        <template #label>
          <TodoTagChip :tag="tag" />
        </template>
      </UCheckbox>
      <p v-if="failure !== ''" role="alert" class="text-sm text-error">{{ failure }}</p>
    </form>

    <template #footer="{ close }">
      <UButton :label="$t('common.action.cancel')" color="neutral" variant="ghost" @click="close()" />
      <UButton type="submit" :form="formId" :label="$t('common.action.save')" :disabled="!changes.dirty.value" :loading="saving" />
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
import { useOpenedWith } from "bmo-ui/app/domain/form-save";
import { useOpenings } from "bmo-ui/app/domain/openings";

import { refusalOf, refusalText } from "~/domain/refusal";

import type { TodoTags } from "~/domain/todo-tags";
import type { TodoItem } from "#shared/types";

const props = defineProps<{ tags: TodoTags; item: TodoItem | null }>();

const open = defineModel<boolean>("open", { default: false });

const emit = defineEmits<{ saved: [] }>();

const { t } = useI18n();
const formId = useId();
const chosen = ref<string[]>([]);
const saving = ref(false);
const failure = ref("");
const openings = useOpenings(() => open.value);

const choices = computed(() => (props.item === null ? [] : props.tags.listOf(props.item.account)));
const changes = useOpenedWith(() => [...chosen.value].sort().join(","), { open });

watch(open, (now) => {
  if (!now || props.item === null) return;

  chosen.value = props.tags.of(props.item).map((tag) => tag.id);
  failure.value = "";
}, { immediate: true });

function tick(id: string, on: boolean): void {
  chosen.value = on ? [...chosen.value, id] : chosen.value.filter((one) => one !== id);
}

async function save(): Promise<void> {
  const item = props.item;

  if (item === null) return;

  saving.value = true;
  failure.value = "";
  try {
    await props.tags.put(item, chosen.value);
    open.value = false;
    emit("saved");
  } catch (error) {
    failure.value = refusalText(refusalOf(error), {}, t, t("tag.error.failed"));
  } finally {
    saving.value = false;
  }
}
</script>
