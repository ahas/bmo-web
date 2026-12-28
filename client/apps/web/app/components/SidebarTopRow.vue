<!-- The side panel's top row (docs/web.md, 「Sidebar」): the search, where the layout has one, and the way to arrange
     the sidebar at its right end. Folded to icons, the two stand one under the other. -->
<template>
  <div class="flex shrink-0 items-center justify-end gap-1" :class="{ 'flex-col': collapsed }">
    <slot />
    <IconButton size="sm" icon="i-material-symbols-tune" :label="$t('screens.action.arrange_sidebar')" @click="arrange" />
  </div>
</template>

<script setup lang="ts">
import { openSettings, useSettings } from "~/domain/settings-dialog";

defineProps<{ collapsed: boolean }>();

const settings = useSettings();
const arrange = () => openSettings(settings, "sidebar");
</script>
