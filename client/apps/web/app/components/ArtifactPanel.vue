<template>
  <!-- A page a link opened, read beside what it came from: a share page, the unit's own, or a console page drawn
       bare (docs/web.md, 「The side panel」). -->
  <div class="flex min-h-0 flex-1 flex-col">
    <EmptyState v-if="share === null" class="p-4" :text="$t('side.status.no_artifact')" />
    <template v-else>
      <div class="flex h-10 shrink-0 items-center gap-1 border-b border-default ps-4 pe-2">
        <span class="min-w-0 flex-1 truncate text-sm text-highlighted">{{ share.title }}</span>
        <UTooltip :text="$t('common.action.refresh')">
          <UButton
            icon="i-material-symbols-refresh"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="$t('common.action.refresh')"
            @click="reloads += 1"
          />
        </UTooltip>
        <UTooltip :text="$t('side.action.copy_address')">
          <UButton
            icon="i-material-symbols-content-copy-outline"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="$t('side.action.copy_address')"
            @click="copyAddress"
          />
        </UTooltip>
        <UTooltip :text="$t('side.action.open_new')">
          <UButton
            icon="i-material-symbols-open-in-new"
            color="neutral"
            variant="ghost"
            size="sm"
            :to="share.href"
            target="_blank"
            :[SHARE_LEAVES_SIDE]="''"
            :aria-label="$t('side.action.open_new')"
          />
        </UTooltip>
        <UTooltip :text="$t('side.action.close_artifact')">
          <UButton
            icon="i-material-symbols-tab-close-outline"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="$t('side.action.close_artifact')"
            @click="closeSideDocument"
          />
        </UTooltip>
      </div>
      <iframe v-if="loaded" :key="`${share.href} ${reloads}`" :src="framed" :title="share.title" class="min-h-0 w-full flex-1 border-0" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { useIsland } from "bmo-ui/app/domain/island";

import { copyText } from "~/domain/copy";
import { closeSideDocument } from "~/domain/side-documents";
import { SHARE_LEAVES_SIDE, framedInSide, useSideShare } from "~/domain/side-panel";

// Whether the reader can see the panel this stands in.
const props = defineProps<{ seen: boolean }>();

const share = useSideShare();
const { t } = useI18n();
const island = useIsland(t);
const base = useRuntimeConfig().app.baseURL;
const framed = computed(() => (share.value === null ? undefined : framedInSide(share.value.href, window.location.origin, base)));
// The frame stands from the first time the page is seen until another page takes its place.
const loaded = ref(false);
watch(
  [() => props.seen, () => share.value?.href],
  ([seen, href], [, before]) => {
    loaded.value = seen || (loaded.value && href === before);
  },
  { immediate: true }
);
// A press of the refresh button makes the frame anew, loading its page alone.
const reloads = defineModel<number>("reloads", { required: true });

// The address the head stands for is put on the clipboard, and the island says whether it went there.
async function copyAddress(): Promise<void> {
  if (share.value === null) return;

  if (await copyText(share.value.href)) island.say({ title: t("side.status.address_copied") });
  else island.say({ title: t("side.error.address_copy_failed"), tone: "error" });
}
</script>
