<template>
  <SettingsDialog v-model:open="open" :title="$t('agents.title.overrun_repository_add')" :dirty="changes">
    <UForm id="overrun-repository-form" :state="form" class="flex flex-col gap-4" @submit="save">
      <UFormField required :label="$t('agents.label.overrun_repository')" name="repository">
        <UInput v-model="form.repository" class="w-full" />
      </UFormField>
      <UFormField required :label="$t('agents.label.overrun_kind')" name="kind">
        <USelect v-model="form.kind" class="w-full" :items="kindItems" />
      </UFormField>
      <UFormField required :label="$t('agents.label.overrun_time')" name="minutes">
        <UInput v-model="form.minutes" class="w-full" :ui="{ base: 'tabular-nums' }" inputmode="numeric">
          <template #trailing>
            <span class="text-sm text-muted">{{ $t("agents.label.notice_unit_minutes") }}</span>
          </template>
        </UInput>
      </UFormField>
      <UAlert v-if="failure !== ''" color="error" variant="subtle" :description="failure" />
    </UForm>

    <template #footer="{ close }">
      <UButton color="neutral" variant="ghost" :label="$t('common.action.cancel')" @click="close()" />
      <UButton type="submit" form="overrun-repository-form" :label="$t('common.action.save')" :loading="busy" :disabled="busy || !complete" />
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";
import { useOpenedWith } from "bmo-ui/app/domain/form-save";

import { figureWritten } from "~/domain/figure-box";
import { overrunKindName } from "~/domain/overruns";

interface Props {
  kinds: readonly string[];
  write: (kind: string, repository: string, minutes: number) => Promise<void>;
}

const props = defineProps<Props>();
const open = defineModel<boolean>("open", { default: false });

const { t } = useI18n();

const form = reactive({ repository: "", kind: "", minutes: "" });
const busy = ref(false);
const failure = ref("");
const changes = useOpenedWith(() => ({ ...form }), { open });
const kindItems = computed(() => props.kinds.map((kind) => ({ value: kind, label: overrunKindName(kind, t) })));
const minutes = computed(() => {
  const asked = figureWritten(form.minutes);

  return asked.readable ? asked.figure : null;
});
const complete = computed(() => form.repository.trim() !== "" && form.kind !== "" && minutes.value !== null);

watch(open, (now) => {
  if (!now) return;

  Object.assign(form, { repository: "", kind: props.kinds[0] ?? "", minutes: "" });
  failure.value = "";
});

async function save(): Promise<void> {
  if (!complete.value) return;

  busy.value = true;
  failure.value = "";
  try {
    await props.write(form.kind, form.repository.trim(), minutes.value!);
    open.value = false;
  } catch (error) {
    failure.value = failureText(error, t("common.error.save_failed"));
  } finally {
    busy.value = false;
  }
}
</script>
