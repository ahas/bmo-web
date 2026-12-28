<!-- The sidebar section (docs/web.md, 「Settings」, the sidebar section): everything the reader arranges of their own
     sidebar in one place, each change kept as it is made, and the way back to the first arrangement. -->
<template>
  <div class="flex flex-col gap-4">
    <template v-if="!layout.known.value">
      <FailedRead
        v-if="layout.failure.value !== null && !layout.reading.value"
        :message="failureText(layout.failure.value, $t('screens.error.sidebar_layout_read'))"
        :reading="layout.reading.value"
        @retry="void layout.read()"
      />
      <ContentSkeleton v-else :rows="3" list-class="flex flex-col" :label="$t('screens.status.sidebar_layout_loading')">
        <div class="flex h-10 items-center gap-2">
          <SkeletonBar class="size-5 shrink-0 rounded-sm" />
          <SkeletonBar class="h-4 w-32" />
        </div>
      </ContentSkeleton>
    </template>
    <template v-else>
      <DialogTabs v-model="tab" :tabs="tabs" :aria-label="$t('common.aria.dialog_tabs')" reading flush>
        <template #apps>
          <SettingsSidebarApps :layout="layout" />
        </template>
        <template #rooms>
          <SettingsSidebarRooms :layout="layout" />
        </template>
        <template #agents>
          <SettingsSidebarAgents :layout="layout" />
        </template>
      </DialogTabs>
      <div class="flex justify-end">
        <UButton color="neutral" variant="ghost" icon="i-material-symbols-restart-alt" :label="$t('screens.action.reset_sidebar')" @click="void reset()" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import { useAdministrator } from "~/domain/access";
import { useConfirm } from "~/domain/confirm";
import { useSectionAccess, useSectionAccessReady } from "~/domain/section-access";
import { useSidebarLayout } from "~/domain/sidebar-layout";
import { accessOf } from "#shared/sections";

const { t } = useI18n();
const askFirst = useConfirm();
const layout = useSidebarLayout();
const administrator = useAdministrator();
const access = useSectionAccess();
const accessReady = useSectionAccessReady();

const tab = ref("apps");
const tabs = computed(() => [
  { value: "apps", label: t("screens.label.apps") },
  ...(administrator.value || !accessReady.value || accessOf(access.value, "rooms").read ? [{ value: "rooms", label: t("common.label.room") }] : []),
  ...(administrator.value ? [{ value: "agents", label: t("screens.label.group_agents") }] : [])
]);

async function reset(): Promise<void> {
  const going = await askFirst({
    title: t("screens.title.sidebar_reset"),
    effect: t("screens.message.sidebar_reset"),
    confirm: t("screens.action.reset_sidebar")
  });

  if (going) await layout.change({ kind: "reset" });
}
</script>
