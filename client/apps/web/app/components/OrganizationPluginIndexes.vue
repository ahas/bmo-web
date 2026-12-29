<template>
  <!-- The public plugin lists the deployment reads, and the repositories and owners it leaves out of them (docs/web.md,
       「System and organisation」, the apps tab with the platform chosen): each change saved as it is made. -->
  <ContentSkeleton v-if="held === null && failure === ''" :rows="3" listClass="flex flex-col divide-y divide-default" :label="$t('apps.status.plugin_indexes_loading')">
    <div class="flex items-center gap-3 py-3">
      <SkeletonLine width="w-1/2" />
    </div>
  </ContentSkeleton>

  <FailedRead v-else-if="held === null" class="py-3" :message="failure" :reading="reading" @retry="void read()" />

  <div v-else class="flex flex-col gap-6">
    <SettingsGroup :title="$t('apps.label.plugin_lists')">
      <EmptyState v-if="held.lists.length === 0" class="py-3" :text="$t('apps.label.plugin_lists_none')" />
      <div v-for="list in held.lists" :key="list.address" class="flex items-center gap-3 py-3" data-plugin-list>
        <span class="min-w-0 grow break-all text-sm text-highlighted">{{ list.address }}</span>
        <USwitch :model-value="list.on" :aria-label="list.address" :disabled="busy !== null" @update:model-value="(on: boolean) => void switchList(list.address, on)" />
        <IconButton icon="i-material-symbols-delete-outline" :label="$t('apps.action.plugin_entry_remove', { name: list.address })" :disabled="busy !== null" @click="void removeList(list.address)" />
      </div>
      <form class="flex flex-col gap-1 py-3" @submit.prevent="void addList()">
        <UFormField :label="$t('apps.label.plugin_list_address')">
          <div class="flex items-center gap-2">
            <UInput v-model="address" class="min-w-0 flex-1" placeholder="https://github.com/owner/repository" autocomplete="off" />
            <UButton type="submit" :label="$t('common.action.add')" :loading="busy === 'lists'" :disabled="busy !== null || address.trim() === ''" />
          </div>
        </UFormField>
      </form>
      <p v-if="refusal.at === 'lists'" role="alert" class="whitespace-pre-line break-words py-3 text-sm text-error">{{ refusal.said }}</p>
    </SettingsGroup>

    <SettingsGroup :title="$t('apps.label.plugin_blocked')">
      <EmptyState v-if="held.blocked.length === 0" class="py-3" :text="$t('apps.label.plugin_blocked_none')" />
      <div v-for="one in held.blocked" :key="one" class="flex items-center gap-3 py-3" data-plugin-blocked>
        <span class="min-w-0 grow break-all text-sm text-highlighted">{{ one }}</span>
        <IconButton icon="i-material-symbols-delete-outline" :label="$t('apps.action.plugin_entry_remove', { name: one })" :disabled="busy !== null" @click="void unblock(one)" />
      </div>
      <form class="flex flex-col gap-1 py-3" @submit.prevent="void block()">
        <UFormField :label="$t('apps.label.plugin_blocked_field')">
          <div class="flex items-center gap-2">
            <UInput v-model="name" class="min-w-0 flex-1" placeholder="owner/repository" autocomplete="off" />
            <UButton type="submit" :label="$t('common.action.add')" :loading="busy === 'blocked'" :disabled="busy !== null || name.trim() === ''" />
          </div>
        </UFormField>
      </form>
      <p v-if="refusal.at === 'blocked'" role="alert" class="whitespace-pre-line break-words py-3 text-sm text-error">{{ refusal.said }}</p>
    </SettingsGroup>
  </div>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import type { PluginIndexes } from "#shared/plugin-indexes";

type Part = "lists" | "blocked";

const { t } = useI18n();
const PATH = "/api/organization/platform/plugin-indexes";

const held = ref<PluginIndexes | null>(null);
const failure = ref("");
const reading = ref(false);
// The part being written.
const busy = ref<Part | null>(null);
const refusal = ref<{ at: Part | null; said: string }>({ at: null, said: "" });
const address = ref("");
const name = ref("");

async function read(): Promise<void> {
  reading.value = true;

  try {
    held.value = await $fetch<PluginIndexes>(PATH);
    failure.value = "";
  } catch (error) {
    failure.value = failureText(error, t("apps.error.plugin_indexes_read_failed"));
  } finally {
    reading.value = false;
  }
}

onMounted(() => void read());

// The whole setting written with one change, its refusal said under the part changed; whether it was taken.
async function write(part: Part, next: PluginIndexes): Promise<boolean> {
  busy.value = part;
  refusal.value = { at: null, said: "" };

  try {
    held.value = await $fetch<PluginIndexes>(PATH, { method: "PUT", body: next });

    return true;
  } catch (error) {
    refusal.value = { at: part, said: failureText(error, t("apps.error.plugin_indexes_failed")) };

    return false;
  } finally {
    busy.value = null;
  }
}

async function addList(): Promise<void> {
  const added = { address: address.value.trim(), on: true };

  if (await write("lists", { ...held.value!, lists: [...held.value!.lists, added] })) address.value = "";
}

async function switchList(at: string, on: boolean): Promise<void> {
  await write("lists", { ...held.value!, lists: held.value!.lists.map((list) => (list.address === at ? { address: at, on } : list)) });
}

async function removeList(at: string): Promise<void> {
  await write("lists", { ...held.value!, lists: held.value!.lists.filter((list) => list.address !== at) });
}

async function block(): Promise<void> {
  const added = name.value.trim();

  // Owners and repositories are named with no regard to case.
  if (held.value!.blocked.some((one) => one.toLowerCase() === added.toLowerCase())) name.value = "";
  else if (await write("blocked", { ...held.value!, blocked: [...held.value!.blocked, added] })) name.value = "";
}

async function unblock(one: string): Promise<void> {
  await write("blocked", { ...held.value!, blocked: held.value!.blocked.filter((other) => other !== one) });
}
</script>
