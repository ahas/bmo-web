<!-- The button that starts and ends changing the sidebar's order where it stands (docs/web.md, 「Sidebar」): one button
     for both states, so it keeps its size and place and the keyboard's focus stays on it. Pressed on a folded sidebar it
     asks the sidebar to unfold, and hands the focus to the button that then stands in the head. -->
<template>
  <IconButton
    data-sidebar-arrange
    :icon="arranging ? 'i-material-symbols-check' : 'i-material-symbols-tune'"
    :label="$t(arranging ? 'screens.action.arrange_done' : 'screens.action.arrange_sidebar')"
    :color="arranging ? 'primary' : 'neutral'"
    :variant="arranging ? 'soft' : 'ghost'"
    @click="toggle"
  />
</template>

<script setup lang="ts">
import { useSidebarArranging } from "~/domain/sidebar-arranging";

const props = defineProps<{ collapsed?: boolean }>();
const emit = defineEmits<{ unfold: [] }>();

const { arranging } = useSidebarArranging();

async function toggle(): Promise<void> {
  if (!props.collapsed) {
    arranging.value = !arranging.value;

    return;
  }

  emit("unfold");
  arranging.value = true;
  await nextTick();
  document.querySelector<HTMLElement>("[data-sidebar-arrange]")?.focus();
}
</script>
