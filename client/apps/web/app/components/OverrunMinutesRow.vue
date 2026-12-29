<template>
  <!-- One target time: a box in minutes, saved once it is left or Enter is pressed, emptied to remove the owner's
       figure. A refusal is said under the label, the box keeping what was written. -->
  <SettingsRow :label="props.label">
    <template #description>
      <span v-if="refusal !== ''" class="text-sm text-error">{{ refusal }}</span>
      <span v-else class="text-sm text-muted">{{ props.description }}</span>
    </template>
    <UInput
      v-model="written"
      class="w-28"
      :ui="{ base: 'text-end tabular-nums' }"
      inputmode="numeric"
      :placeholder="props.placeholder"
      :loading="saving"
      :aria-label="props.name"
      @keyup.enter="save"
      @blur="save"
    >
      <template #trailing>
        <span class="text-sm text-muted">{{ $t("agents.label.notice_unit_minutes") }}</span>
      </template>
    </UInput>
    <slot />
  </SettingsRow>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import { figureWords, figureWritten } from "~/domain/figure-box";

interface Props {
  label: string;
  description: string;
  // What the box is called to a reader who does not see its row.
  name: string;
  // The owner's figure, or null where none is set.
  figure: number | null;
  placeholder?: string;
  write: (figure: number | null) => Promise<void>;
}

const props = withDefaults(defineProps<Props>(), { placeholder: undefined });

const { t } = useI18n();

const written = ref(figureWords(props.figure));
const saving = ref(false);
const refusal = ref("");
// The words last refused, so leaving the box after Enter does not ask the same again.
const refused = ref<string | null>(null);

watch(
  () => props.figure,
  (figure) => {
    if (!saving.value) written.value = figureWords(figure);
  }
);

async function save(): Promise<void> {
  if (saving.value || written.value === refused.value) return;

  const asked = figureWritten(written.value);

  if (!asked.readable || asked.figure === props.figure) {
    written.value = figureWords(props.figure);
    refusal.value = "";
    return;
  }

  saving.value = true;
  try {
    await props.write(asked.figure);
    written.value = figureWords(props.figure);
    refusal.value = "";
    refused.value = null;
  } catch (error) {
    refusal.value = failureText(error, t("common.error.save_failed"));
    refused.value = (error as { statusCode?: number } | null)?.statusCode === 400 ? written.value : null;
  } finally {
    saving.value = false;
  }
}
</script>
