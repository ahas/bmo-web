<template>
  <!-- The sidebar's head in every shell: the console's mark, which leads home, the button that changes the sidebar's
       order, where the sidebar stands open, and the fold. In the desktop app's
       window it is the window's drag region beside the title bar, and leaves the room of the system's own window
       buttons where they stand inset (docs/web.md, 「The desktop app's window」). -->
  <div class="flex min-w-0 flex-1 items-center self-stretch" :data-tauri-drag-region="desktopApp === null ? undefined : 'deep'">
    <!-- The console's own mark rather than a stock icon: the tab's icon in the console's own colours, so the picture
         on a tab, on a home screen and at the top of the sidebar are read as one. It is pressed like every row under
         it, so it wears their box — the same height and the same inner inset, which puts the mark on the column the
         sidebar's icons stand on and answers a hover and a press in their colours. -->
    <NuxtLink
      v-if="!props.collapsed"
      :to="props.home"
      class="flex items-center gap-2 rounded-md px-2.5 py-1 transition-colors hover:bg-elevated active:bg-accented"
    >
      <BmoMark class="size-5 shrink-0" />
      <span class="font-bold text-highlighted">{{ consoleName($t) }}</span>
    </NuxtLink>

    <div class="ms-auto flex shrink-0 items-center gap-1">
      <SidebarArrangeButton v-if="!props.collapsed" />
      <!-- Collapsing is a desktop affair; the drawer below lg is closed by tapping away. -->
      <UTooltip :text="props.collapsed ? $t('common.action.expand') : $t('common.action.collapse')" :content="{ side: 'right' }">
        <UDashboardSidebarCollapse class="hidden lg:flex" />
      </UTooltip>
    </div>
    <span class="sr-only" role="status">{{ arranging ? $t("screens.status.arranging") : "" }}</span>
  </div>
</template>

<script setup lang="ts">
import { useDesktopApp } from "~/domain/desktop-app";
import { useSidebarArranging } from "~/domain/sidebar-arranging";
import { consoleName } from "#shared/agent-names";

const props = defineProps<{ collapsed?: boolean; home: string }>();

// The desktop app the console runs in, where it does.
const desktopApp = useDesktopApp();
const { arranging } = useSidebarArranging();
</script>
