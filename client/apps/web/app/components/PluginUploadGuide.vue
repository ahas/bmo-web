<template>
  <!-- How a plugin is put on the public lists and taken off them (docs/web.md, 「App catalogue」): the steps, the topic
       the lists read off their own files, and each list's own account of itself and of what it refused. -->
  <SettingsDialog v-model:open="open" :title="$t('app_catalogue.title.upload_guide')">
    <ol class="flex list-decimal flex-col gap-2 ps-5 text-sm text-default">
      <li class="break-keep break-words">{{ $t("app_catalogue.message.upload_repository") }}</li>
      <li class="break-keep break-words">{{ $t("app_catalogue.message.upload_manifest") }}</li>
      <li class="break-keep break-words">{{ $t("app_catalogue.message.upload_pictures") }}</li>
      <li class="break-keep break-words">{{ topics === "" ? $t("app_catalogue.message.upload_topic_unread") : $t("app_catalogue.message.upload_topic", { topic: topics }) }}</li>
      <li class="break-keep break-words">{{ $t("app_catalogue.message.upload_wait") }}</li>
    </ol>

    <dl class="flex flex-col gap-1 text-sm">
      <dt class="font-medium text-highlighted">{{ $t("app_catalogue.label.upload_adult") }}</dt>
      <dd class="break-keep break-words text-muted">{{ $t("app_catalogue.message.upload_adult") }}</dd>
      <dt class="pt-2 font-medium text-highlighted">{{ $t("app_catalogue.label.upload_remove") }}</dt>
      <dd class="break-keep break-words text-muted">{{ $t("app_catalogue.message.upload_remove") }}</dd>
    </dl>

    <ul v-if="lists.length > 0" class="flex flex-col divide-y divide-default">
      <li v-for="list in lists" :key="list.address" class="flex min-w-0 flex-wrap items-center gap-2 py-2">
        <span class="min-w-0 flex-1 break-words text-sm text-highlighted">{{ list.title ?? list.address }}</span>
        <UButton :to="`${list.site}#readme`" target="_blank" rel="noopener noreferrer" color="neutral" variant="outline" size="sm" trailing-icon="i-material-symbols-open-in-new" label="README" />
        <UButton :to="`${list.site}/blob/HEAD/listed.json`" target="_blank" rel="noopener noreferrer" color="neutral" variant="outline" size="sm" trailing-icon="i-material-symbols-open-in-new" label="listed.json" />
      </li>
    </ul>
  </SettingsDialog>
</template>

<script setup lang="ts">
import type { CataloguePublicSource } from "#shared/app-catalogue";

const props = defineProps<{ sources: CataloguePublicSource[] }>();
const open = defineModel<boolean>("open", { default: false });

const lists = computed(() => props.sources.filter((source) => source.site !== null));
// The topics the lists read name, none where no list has been read.
const topics = computed(() => [...new Set(props.sources.flatMap((source) => (source.topic === null ? [] : [source.topic])))].join(", "));
</script>
