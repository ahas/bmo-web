<!-- A folder's head in the sidebar (docs/web.md, 「Sidebar」): the press that folds it, its coloured mark, its name,
     the new messages in it whether it stands open or not, and its menu at the end. -->
<template>
  <div class="flex min-w-0 items-center gap-1" :data-folder-head="name">
    <button
      type="button"
      class="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-start text-sm font-semibold hover:bg-elevated active:bg-accented focus-inset"
      :aria-expanded="open"
      @click="emit('toggle')"
    >
      <UIcon :name="open ? 'i-material-symbols-folder-open-outline' : 'i-material-symbols-folder'" class="size-5 shrink-0" :class="folderTone(colour)" />
      <span class="min-w-0 flex-1 truncate">{{ name }}</span>
      <UBadge v-if="count > 0" v-bind="COUNT_BADGE" color="primary" :label="unreadLabel(count) ?? String(count)" />
      <UIcon name="i-material-symbols-keyboard-arrow-down" class="size-5 shrink-0 text-muted transition-transform" :class="open ? '' : '-rotate-90'" />
    </button>
    <UDropdownMenu v-if="acts.length > 0" :items="menu" :content="menuContent">
      <IconButton size="xs" icon="i-material-symbols-more-horiz" :label="$t('screens.action.folder_menu', { name })" />
    </UDropdownMenu>
  </div>
</template>

<script setup lang="ts">
import { folderTone } from "~/domain/folder-colours";
import { COUNT_BADGE } from "~/domain/numbers";
import { unreadLabel } from "~/domain/room-list";

import type { DropdownMenuItem } from "@nuxt/ui";
import type { FolderColour } from "#shared/sidebar-layout";

const props = defineProps<{ name: string; colour: FolderColour | null; count: number; open: boolean; acts: DropdownMenuItem[][] }>();

const emit = defineEmits<{ toggle: [] }>();

// The menu hands the focus back to its button as it closes, which the dialog a choice opens would read as a press
// outside itself; so a menu closing on a choice leaves the focus where the dialog put it.
let chosen = false;

const menu = computed<DropdownMenuItem[][]>(() =>
  props.acts.map((group) =>
    group.map((act) => ({
      ...act,
      onSelect: (event: Event) => {
        chosen = true;
        act.onSelect?.(event);
      }
    }))
  )
);

const menuContent = {
  align: "end" as const,
  onCloseAutoFocus: (event: Event) => {
    if (chosen) event.preventDefault();

    chosen = false;
  }
};
</script>
