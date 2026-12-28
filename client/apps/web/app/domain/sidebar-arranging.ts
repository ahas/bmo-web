import type { Ref } from "vue";

// Whether the sidebar's order is being changed: one state for the desktop sidebar and the drawer's, kept nowhere.

export function useSidebarArranging(): { arranging: Ref<boolean>; stayWhileArranging: (event: MouseEvent) => void } {
  const arranging = useState<boolean>("bmo-sidebar-arranging", () => false);

  // Taken in the capture phase, so a press on a row, a key's among them, never reaches its link.
  function stayWhileArranging(event: MouseEvent): void {
    if (!arranging.value || !(event.target instanceof Element) || event.target.closest("a[href]") === null) return;

    event.preventDefault();
    event.stopPropagation();
  }

  return { arranging, stayWhileArranging };
}

// The drawer stays built while closed, so closing it has to end the arranging itself.
export function endArrangingWith(open: Ref<boolean>, folded: Ref<boolean>): void {
  const { arranging } = useSidebarArranging();
  const end = () => {
    arranging.value = false;
  };

  watch(open, (now) => {
    if (!now) end();
  });
  watch(folded, (now) => {
    if (now) end();
  });
  onUnmounted(end);
}
