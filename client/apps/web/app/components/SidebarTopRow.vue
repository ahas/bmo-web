<!-- The row under the side panel's head (docs/web.md, 「Sidebar」): the search, where the layout has one, across its whole
     width. While the sidebar's order is being changed it says so in the search's place and leads to the settings' own
     arranging. Folded to icons, the arranging button stands under the search, the head having no room for it. A shell
     with no search has no row until there is something to say. -->
<template>
  <div v-if="collapsed || arranging || $slots.default" class="flex shrink-0 items-center gap-1" :class="collapsed ? 'flex-col' : 'min-h-8'">
    <template v-if="arranging && !collapsed">
      <span class="min-w-0 flex-1 truncate ps-2.5 text-sm text-muted">{{ $t("screens.status.arranging") }}</span>
      <IconButton size="sm" icon="i-material-symbols-settings-outline" :label="$t('screens.action.arrange_in_settings')" @click="arrangeInSettings" />
    </template>
    <slot v-else />
    <SidebarArrangeButton v-if="collapsed" collapsed @unfold="emit('unfold')" />
  </div>
</template>

<script setup lang="ts">
import { openSettings, useSettings } from "~/domain/settings-dialog";
import { useSidebarArranging } from "~/domain/sidebar-arranging";

defineProps<{ collapsed: boolean }>();
const emit = defineEmits<{ unfold: [] }>();

const settings = useSettings();
const { arranging } = useSidebarArranging();
const arrangeInSettings = () => openSettings(settings, "sidebar");
</script>
