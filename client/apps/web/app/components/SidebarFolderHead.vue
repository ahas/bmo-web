<!-- A folder's head in the sidebar (docs/web.md, 「Sidebar」): the press that folds it, its coloured mark, its name and
     the new messages in it whether it stands open or not. A right press, a held finger or the keyboard's menu key on
     it asks its menu. -->
<template>
  <div ref="row" class="min-w-0" :data-folder-head="name" @pointerdown.capture="lift.notePointer" @click.capture="lift.swallowLift">
    <button
      type="button"
      class="flex h-8 w-full min-w-0 items-center gap-1.5 rounded-md ps-1.5 pe-2.5 text-start text-sm font-semibold hover:bg-elevated active:bg-accented focus-inset"
      :aria-expanded="open"
      @click="emit('toggle')"
      @contextmenu="ask"
    >
      <UIcon :name="open ? 'i-material-symbols-folder-open-outline' : 'i-material-symbols-folder'" class="size-5 shrink-0" :class="folderTone(colour)" />
      <span class="min-w-0 flex-1 truncate">{{ name }}</span>
      <UBadge v-if="count > 0" v-bind="COUNT_BADGE" color="primary" :label="unreadLabel(count) ?? String(count)" />
      <UIcon name="i-material-symbols-keyboard-arrow-down" class="size-5 shrink-0 text-muted transition-transform" :class="open ? '' : '-rotate-90'" />
    </button>
    <PointMenu ref="menu" :content="menuContent" @update:open="lift.menuOpened" />
  </div>
</template>

<script setup lang="ts">
import { folderTone } from "~/domain/folder-colours";
import { useHeldMenuLift } from "~/domain/held-menu";
import { keepDialogFocus } from "~/domain/menu-focus";
import { COUNT_BADGE } from "~/domain/numbers";
import { unreadLabel } from "~/domain/room-list";

import type { ContextMenuItem } from "@nuxt/ui";
import type { FolderColour } from "#shared/sidebar-layout";

const props = defineProps<{ name: string; colour: FolderColour | null; count: number; open: boolean; acts: ContextMenuItem[][] }>();

const emit = defineEmits<{ toggle: [] }>();

const row = useTemplateRef<HTMLElement>("row");
const menu = useTemplateRef<{ openAt: (acts: ContextMenuItem[][], at: { x: number; y: number }) => void }>("menu");
const lift = useHeldMenuLift();
const menuContent = { onCloseAutoFocus: (event: Event) => keepDialogFocus(event, row.value) };

// Heard on the button alone: the menu is opened by an event of its own that bubbles through the row.
function ask(event: MouseEvent): void {
  if (event.defaultPrevented || props.acts.length === 0) return;

  event.preventDefault();
  menu.value?.openAt(props.acts, { x: event.clientX, y: event.clientY });
}
</script>
