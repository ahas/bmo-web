<template>
  <!-- How the voice briefing reads a message to the signed-in account (docs/web.md, 「Settings」, the voice briefing
       section), kept as it is pressed; a refused change springs back with the reason under it. -->
  <div>
    <ContentSkeleton v-if="reading === null && failure === ''" :rows="1" listClass="flex flex-col divide-y divide-default" :label="$t('briefing.status.settings_loading')">
      <div class="flex items-center gap-4 py-3">
        <div class="min-w-0 flex-1">
          <SkeletonLine width="w-1/4" />
        </div>
        <SkeletonBar class="h-8 w-32 shrink-0" />
      </div>
    </ContentSkeleton>

    <div v-else-if="reading === null" class="flex flex-col items-end gap-3">
      <UAlert class="w-full" color="error" variant="subtle" :description="failure" />
      <UButton color="neutral" variant="subtle" icon="i-material-symbols-refresh" :label="$t('common.action.refresh')" :loading="loading" @click="read" />
    </div>

    <div v-else class="flex flex-col gap-3">
      <SettingsGroup>
        <SettingsRow :label="$t('briefing.label.reading')">
          <SettingsSegment v-model="chosen" :items="items" :label="$t('briefing.label.reading')" />
        </SettingsRow>
      </SettingsGroup>
      <p v-if="failure !== ''" role="alert" class="text-sm text-error">{{ failure }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import type { BriefingChoice, BriefingReading } from "#shared/room-shapes";

const { t } = useI18n();

const reading = ref<BriefingReading | null>(null);
const loading = ref(false);
const saving = ref(false);
const failure = ref("");

const items = computed(() => [
  { label: t("briefing.label.reading_summary"), value: "summary" },
  { label: t("briefing.label.reading_whole"), value: "whole" }
]);
const chosen = computed({
  get: () => reading.value ?? "",
  set: (next: string) => void save(next as BriefingReading)
});

async function read(): Promise<void> {
  loading.value = true;

  try {
    reading.value = (await $fetch<BriefingChoice>("/api/account/voice-briefing")).reading;
    failure.value = "";
  } catch (error) {
    failure.value = failureText(error, t("briefing.error.settings_read_failed"));
  } finally {
    loading.value = false;
  }
}

// One save at a time, so two quick presses cannot be kept in the wrong order.
async function save(next: BriefingReading): Promise<void> {
  const before = reading.value;

  if (saving.value || before === next) return;

  saving.value = true;
  failure.value = "";
  reading.value = next;

  try {
    reading.value = (await $fetch<BriefingChoice>("/api/account/voice-briefing", { method: "PUT", body: { reading: next } })).reading;
  } catch (error) {
    reading.value = before;
    failure.value = failureText(error, t("briefing.error.settings_write_failed"));
  } finally {
    saving.value = false;
  }
}

onMounted(() => void read());
</script>
