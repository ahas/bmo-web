<!-- The side panel's top row (docs/web.md, 「Sidebar」): the search, where the layout has one, and at its right end the
     button that changes the sidebar's order where it stands. While it does, the row says so in the search's place and
     leads to the settings' own arranging. Folded to icons, the two stand one under the other, and the button asks the
     sidebar to unfold. -->
<template>
  <div class="flex shrink-0 items-center justify-end gap-1" :class="collapsed ? 'flex-col' : 'min-h-8'">
    <template v-if="arranging && !collapsed">
      <span class="min-w-0 flex-1 truncate ps-2.5 text-sm text-muted">{{ $t("screens.status.arranging") }}</span>
      <IconButton size="sm" icon="i-material-symbols-settings-outline" :label="$t('screens.action.arrange_in_settings')" @click="arrangeInSettings" />
    </template>
    <slot v-else />
    <!-- One button for both states, so it keeps its size and place and the keyboard's focus stays on it. -->
    <IconButton
      size="sm"
      :icon="arranging ? 'i-material-symbols-check' : 'i-material-symbols-tune'"
      :label="$t(arranging ? 'screens.action.arrange_done' : 'screens.action.arrange_sidebar')"
      :color="arranging ? 'primary' : 'neutral'"
      :variant="arranging ? 'soft' : 'ghost'"
      @click="toggle"
    />
    <span class="sr-only" role="status">{{ arranging ? $t("screens.status.arranging") : "" }}</span>
  </div>
</template>

<script setup lang="ts">
import { openSettings, useSettings } from "~/domain/settings-dialog";
import { useSidebarArranging } from "~/domain/sidebar-arranging";

const props = defineProps<{ collapsed: boolean }>();
const emit = defineEmits<{ unfold: [] }>();

const settings = useSettings();
const { arranging } = useSidebarArranging();
const arrangeInSettings = () => openSettings(settings, "sidebar");

function toggle(): void {
  if (props.collapsed) emit("unfold");

  arranging.value = props.collapsed || !arranging.value;
}
</script>
