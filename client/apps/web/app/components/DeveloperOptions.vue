<template>
  <!-- The developer options (docs/web.md, 「System and organisation」, the developer options tab): the switch that has
       ended live talks looked back over, then the overrun watch: its switch, the target time of each kind of work,
       and the times a repository has of its own. -->
  <div class="flex flex-col gap-4">
    <ContentSkeleton v-if="held === null && failure === ''" :rows="4" list-class="flex flex-col divide-y divide-default" :label="$t('agents.status.overrun_settings_loading')">
      <div class="flex items-center gap-4 py-3">
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <SkeletonLine width="w-1/3" />
          <SkeletonLine width="w-1/2" />
        </div>
        <SkeletonBar class="h-8 w-28 shrink-0 rounded-md" />
      </div>
    </ContentSkeleton>

    <FailedRead v-else-if="held === null" class="py-3" :message="failure" :reading="reading" @retry="void read()" />

    <template v-else>
      <SettingsGroup>
        <SettingsRow :label="$t('agents.label.live_review')" :description="$t('agents.message.live_review_hint')">
          <USwitch :model-value="held.liveReview" :loading="reviewSwitching" :disabled="reviewSwitching" :aria-label="$t('agents.label.live_review')" @update:model-value="(on: boolean) => void turnReview(on)" />
        </SettingsRow>
        <p v-if="reviewFailure !== ''" role="alert" class="break-words py-2 text-sm text-error">{{ reviewFailure }}</p>
      </SettingsGroup>

      <SettingsGroup>
        <SettingsRow :label="$t('agents.label.overrun_watch')" :description="$t('agents.label.overrun_watch_note')">
          <USwitch :model-value="held.watch" :loading="switching" :disabled="switching" :aria-label="$t('agents.label.overrun_watch')" @update:model-value="(on: boolean) => void turn(on)" />
        </SettingsRow>
        <p v-if="switchFailure !== ''" role="alert" class="break-words py-2 text-sm text-error">{{ switchFailure }}</p>
      </SettingsGroup>

      <SettingsGroup :title="$t('agents.title.overrun_kind_times')">
        <OverrunMinutesRow
          v-for="limit in held.kinds"
          :key="limit.kind"
          :label="kindName(limit.kind)"
          :description="$t('agents.label.overrun_default', { n: countText(limit.defaultMinutes) })"
          :name="kindName(limit.kind)"
          :figure="limit.minutes"
          :placeholder="countText(limit.defaultMinutes)"
          :write="(minutes) => change({ kind: limit.kind, repository: null, minutes })"
        />
      </SettingsGroup>

      <SettingsGroup :title="$t('agents.title.overrun_repository_times')">
        <template #aside>
          <UButton color="neutral" variant="subtle" icon="i-material-symbols-add" :label="$t('common.action.add')" :disabled="held.kinds.length === 0" data-overrun-repository-add @click="adding = true" />
        </template>
        <OverrunMinutesRow
          v-for="row in repositoryRows"
          :key="`${row.kind} ${row.repository}`"
          :label="row.repository"
          :description="kindName(row.kind)"
          :name="`${row.repository} ${kindName(row.kind)}`"
          :figure="row.minutes"
          :write="(minutes) => change({ kind: row.kind, repository: row.repository, minutes })"
        >
          <UTooltip :text="$t('common.action.delete')">
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-material-symbols-delete-outline"
              :aria-label="$t('agents.action.overrun_repository_delete', { name: `${row.repository} ${kindName(row.kind)}` })"
              @click="void remove(row.kind, row.repository)"
            />
          </UTooltip>
        </OverrunMinutesRow>
        <EmptyState v-if="repositoryRows.length === 0" class="py-3" :text="$t('agents.label.overrun_repository_none')" />
        <p v-if="removeFailure !== ''" role="alert" class="break-words py-2 text-sm text-error">{{ removeFailure }}</p>
      </SettingsGroup>

      <OverrunRepositoryDialog v-model:open="adding" :kinds="held.kinds.map((limit) => limit.kind)" :write="(kind, repository, minutes) => change({ kind, repository, minutes })" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import { countText } from "~/domain/numbers";
import { overrunKindName } from "~/domain/overruns";

import type { DeveloperOptionAsk, DeveloperOptionsView } from "#shared/developer-options";

const { t } = useI18n();

const held = ref<DeveloperOptionsView | null>(null);
// A failed read stands until a read goes through.
const failure = ref("");
const reading = ref(false);
const switching = ref(false);
const switchFailure = ref("");
const reviewSwitching = ref(false);
const reviewFailure = ref("");
const removeFailure = ref("");
const adding = ref(false);

const repositoryRows = computed(() =>
  (held.value?.kinds ?? []).flatMap((limit) => Object.entries(limit.repositories).map(([repository, minutes]) => ({ kind: limit.kind, repository, minutes })))
);

const kindName = (kind: string): string => overrunKindName(kind, t);

async function read(): Promise<void> {
  reading.value = true;
  try {
    held.value = await $fetch<DeveloperOptionsView>("/api/developer-options");
    failure.value = "";
  } catch (error) {
    failure.value = failureText(error, t("agents.error.overrun_settings_read_failed"));
  } finally {
    reading.value = false;
  }
}

// Each change rewrites the whole list at the agency, so they go one after another.
let queue: Promise<unknown> = Promise.resolve();

function change(body: DeveloperOptionAsk): Promise<void> {
  const sent = queue.then(async () => {
    held.value = await $fetch<DeveloperOptionsView>("/api/developer-options", { method: "PUT", body });
  });

  queue = sent.catch(() => undefined);

  return sent;
}

async function turn(on: boolean): Promise<void> {
  switching.value = true;
  try {
    await change({ watch: on });
    switchFailure.value = "";
  } catch (error) {
    switchFailure.value = failureText(error, t("common.error.save_failed"));
  } finally {
    switching.value = false;
  }
}

async function turnReview(on: boolean): Promise<void> {
  reviewSwitching.value = true;
  try {
    await change({ liveReview: on });
    reviewFailure.value = "";
  } catch (error) {
    reviewFailure.value = failureText(error, t("common.error.save_failed"));
  } finally {
    reviewSwitching.value = false;
  }
}

async function remove(kind: string, repository: string): Promise<void> {
  try {
    await change({ kind, repository, minutes: null });
    removeFailure.value = "";
  } catch (error) {
    removeFailure.value = failureText(error, t("common.error.save_failed"));
  }
}

onMounted(() => void read());
</script>
