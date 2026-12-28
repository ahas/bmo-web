<!-- The sidebar's apps in the reader's folders (docs/web.md, 「Sidebar」). Spread, the folders' heads and their apps are
     one sortable list: a head carried moves its folder, an app carried moves within or between folders, and an app let
     go on a folded head goes into it. A right press or a held finger on an app asks its menu. Folded to icons, an open
     folder stands its apps' marks and a folded one a single mark that opens them beside it. Hidden apps stand under
     the press that shows them. -->
<template>
  <nav :aria-label="$t('screens.label.apps')" class="flex flex-col">
    <div ref="surface" class="flex flex-col" @pointerdown.capture="lift.notePointer" @contextmenu="ask" @click.capture="lift.swallowLift">
      <template v-if="collapsed">
        <template v-for="menu in stood.menus.folders" :key="menu.folder.id">
          <UNavigationMenu
            v-if="isOpen(menu.folder.id)"
            :aria-label="menu.name"
            :items="appRows(namedWhenFolded(menu.folded, true))"
            collapsed
            tooltip
            orientation="vertical"
          >
            <template #read-name-label="{ item }">
              <SidebarReadName :name="String(item.label)" :original="item.original" />
            </template>
          </UNavigationMenu>
          <UNavigationMenu v-else :items="[folded(menu)]" collapsed tooltip popover orientation="vertical">
            <template #read-name-label="{ item }">
              <SidebarReadName :name="String(item.label)" :original="item.original" />
            </template>
          </UNavigationMenu>
        </template>
      </template>
      <SortableList
        v-else
        :items="rows"
        :item-key="(row: Row) => row.key"
        :item-label="(row: Row) => row.label"
        :movable="() => carriable"
        :joins="joins"
        tag="div"
        item-tag="div"
        filling="unfolds"
        list-class="flex flex-col"
        @carry="hold"
        @move="carried"
        @join="joined"
      >
        <template #row="{ item: row, index }">
          <div v-if="row.kind === 'folder'" class="flex min-w-0 items-center pt-2">
            <SortableHandle v-if="carriable" :index="index" />
            <SidebarFolderHead
              class="min-w-0 flex-1"
              :name="row.label"
              :colour="row.menu.folder.colour"
              :count="row.menu.count"
              :open="isOpen(row.folder)"
              :acts="folderActs(row.menu)"
              :menu-label="$t('screens.action.folder_menu', { name: row.label })"
              @toggle="setFold(row.folder, !isOpen(row.folder))"
            />
          </div>
          <div v-else class="flex min-w-0 items-center">
            <SortableHandle v-if="carriable" :index="index" />
            <UNavigationMenu as="div" class="min-w-0 flex-1 ps-3" :items="row.items" tooltip orientation="vertical">
              <template #read-name-label="{ item }">
                <SidebarReadName :name="String(item.label)" :original="item.original" />
              </template>
            </UNavigationMenu>
          </div>
        </template>
      </SortableList>

      <div class="flex min-w-0" :class="collapsed ? 'flex-col items-center' : 'mt-2 items-center gap-1'">
        <template v-if="stood.menus.hidden.items.length > 0">
          <UChip v-if="collapsed" :show="stood.menus.hidden.count > 0" inset>
            <IconButton
              size="sm"
              :icon="hiddenOpen ? 'i-material-symbols-visibility-off-outline' : 'i-material-symbols-visibility-outline'"
              :label="hiddenNamed"
              :aria-expanded="hiddenOpen"
              @click="hiddenOpen = !hiddenOpen"
            />
          </UChip>
          <button
            v-else
            type="button"
            class="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2.5 text-start text-sm text-muted hover:bg-elevated hover:text-highlighted active:bg-accented focus-inset"
            :aria-expanded="hiddenOpen"
            @click="hiddenOpen = !hiddenOpen"
          >
            <UIcon :name="hiddenOpen ? 'i-material-symbols-visibility-off-outline' : 'i-material-symbols-visibility-outline'" class="size-5 shrink-0" />
            <span class="min-w-0 flex-1 truncate">{{ hiddenLabel }}</span>
            <UBadge v-if="stood.menus.hidden.count > 0" v-bind="COUNT_BADGE" color="primary" :label="unreadLabel(stood.menus.hidden.count) ?? String(stood.menus.hidden.count)" />
          </button>
        </template>
        <span v-if="!collapsed && stood.menus.hidden.items.length === 0" class="flex-1" />
        <IconButton size="sm" icon="i-material-symbols-tune" :label="$t('screens.action.arrange_sidebar')" @click="arrange" />
      </div>
      <UNavigationMenu
        v-if="hiddenOpen && stood.menus.hidden.items.length > 0"
        class="opacity-60"
        :aria-label="$t('screens.label.hidden_apps')"
        :items="appRows(collapsed ? namedWhenFolded(stood.menus.hidden.folded, true) : stood.menus.hidden.items)"
        :collapsed="collapsed"
        tooltip
        orientation="vertical"
      >
        <template #read-name-label="{ item }">
          <SidebarReadName :name="String(item.label)" :original="item.original" />
        </template>
      </UNavigationMenu>
    </div>
    <PointMenu ref="menu" @update:open="lift.menuOpened" />
    <FolderDialog v-model:asked="asked" />
  </nav>
</template>

<script setup lang="ts">
import { useHoldMenu } from "bmo-ui/app/domain/holdmenu";

import { carriedSidebarChange, isDefaultFolder } from "#shared/sidebar-layout";

import { useAppFolds } from "~/domain/app-folds";
import { isUnfolded } from "~/domain/agents";
import { useCarryHold } from "~/domain/carry-hold";
import { useConfirm } from "~/domain/confirm";
import { newFolderId } from "~/domain/folder-dialog";
import { useHeldMenuLift } from "~/domain/held-menu";
import { COUNT_BADGE, countText } from "~/domain/numbers";
import { unreadLabel } from "~/domain/room-list";
import { openSettings, useSettings } from "~/domain/settings-dialog";
import { folderName, namedWhenFolded } from "~/domain/screens";
import { foldedFolder } from "~/domain/folded-folder";

import type { ContextMenuItem, DropdownMenuItem, NavigationMenuItem } from "@nuxt/ui";
import type { SidebarRow } from "#shared/sidebar-layout";
import type { ReadNameItem } from "~/domain/own-screen-names";
import type { AskedFolder } from "~/domain/folder-dialog";
import type { AppMenus, FolderMenu } from "~/domain/screens";
import type { SidebarLayoutBook } from "~/domain/sidebar-layout-book";

const props = defineProps<{ menus: AppMenus; layout: SidebarLayoutBook; collapsed: boolean }>();

const { t } = useI18n();
const askFirst = useConfirm();
const { folds, setFold } = useAppFolds();
const settings = useSettings();
const arrange = () => openSettings(settings, "sidebar");

// What is drawn stands still while a row is in the reader's hand, whatever is read meanwhile.
const { value: stood, hold } = useCarryHold(() => ({ menus: props.menus, folds: folds.value }));

const isOpen = (id: string) => isUnfolded(stood.value.folds, id);
// Nothing is changed before the reader's own arrangement is known.
const carriable = computed(() => !props.collapsed && props.layout.known.value);
const hiddenOpen = ref(false);
const hiddenLabel = computed(() => t("screens.action.show_hidden_apps"));
// Folded, the count stands as a dot, so the name says it.
const hiddenNamed = computed(() => {
  const { count } = stood.value.menus.hidden;

  return count === 0 ? hiddenLabel.value : t("screens.aria.screen_unread", { name: hiddenLabel.value, count: countText(count) });
});

// A row drawn through the read-name slot where its name stands in a reading.
type AppItem = NavigationMenuItem | ReadNameItem;

type Row = SidebarRow & { key: string; label: string } & ({ kind: "folder"; menu: FolderMenu } | { kind: "app"; items: AppItem[] });

// An app's row carries its address, which a right press or a held finger on it asks the app's menu for.
function appRows(items: NavigationMenuItem[]): AppItem[] {
  return items.map((item) => ({ ...item, "data-app-row": String(item.to) }));
}

const rows = computed<Row[]>(() =>
  stood.value.menus.folders.flatMap((menu): Row[] => {
    const folder = menu.folder.id;
    const head: Row = { kind: "folder", folder, key: `folder:${folder}`, label: menu.name, menu };

    if (!isOpen(folder)) return [head];

    return [
      head,
      ...appRows(menu.items).map((item): Row => ({ kind: "app", folder, app: String(item.to), key: `app:${String(item.to)}`, label: String(item.label), items: [item] }))
    ];
  })
);

const drawn = computed(() =>
  stood.value.menus.folders.map((menu) => ({ id: menu.folder.id, order: menu.folder.order, open: isOpen(menu.folder.id), apps: menu.items.map((item) => String(item.to)) }))
);

// A change is drawn by the time its answer is, so the list keeps where the row was set down until then.
function carried(from: number, to: number): Promise<void> | undefined {
  const change = carriedSidebarChange(rows.value, drawn.value, from, to);

  if (change === null) return undefined;

  void props.layout.change(change);

  return nextTick();
}

function joins(row: Row, onto: Row): boolean {
  return row.kind === "app" && onto.kind === "folder" && onto.folder !== row.folder && !isOpen(onto.folder);
}

function joined(from: number, onto: number): Promise<void> | undefined {
  const row = rows.value[from];
  const head = rows.value[onto];

  if (row?.kind !== "app" || head === undefined) return undefined;

  void props.layout.change({ kind: "move-app", app: row.app, folder: head.folder });

  return nextTick();
}

// A folded folder of the folded sidebar, its apps opening beside it.
function folded(menu: FolderMenu): AppItem {
  return foldedFolder(t, { id: menu.folder.id, name: menu.name, colour: menu.folder.colour, count: menu.count }, menu.items);
}

const asked = ref<AskedFolder | null>(null);

function editFolder(menu: FolderMenu): void {
  const { id, name, colour } = menu.folder;

  asked.value = {
    title: t("screens.title.folder_edit"),
    stands: true,
    name,
    colour,
    ...(isDefaultFolder(id) ? { fallback: folderName(t, { ...menu.folder, name: null }) } : {}),
    save: (renamed, recoloured) => void props.layout.change({ kind: "restyle", list: "appFolders", id, name: renamed, colour: recoloured })
  };
}

function newFolder(app: string): void {
  asked.value = {
    title: t("screens.title.folder_new"),
    stands: false,
    name: null,
    colour: "sky",
    save: (name, colour) => {
      const id = newFolderId();

      setFold(id, true);
      void props.layout.change({ kind: "add-folder", id, name, colour, apps: [app] });
    }
  };
}

async function dropFolder(menu: FolderMenu): Promise<void> {
  const going = await askFirst({
    title: t("screens.title.folder_delete"),
    item: menu.name,
    effect: t("screens.message.folder_delete"),
    confirm: t("common.action.delete")
  });

  if (going) await props.layout.change({ kind: "drop", list: "appFolders", id: menu.folder.id });
}

function folderActs(menu: FolderMenu): DropdownMenuItem[][] {
  if (!props.layout.known.value) return [];

  const { id, order } = menu.folder;
  const apps = menu.items.map((item) => String(item.to));
  const styling: DropdownMenuItem[] = [{ label: t("screens.action.folder_edit"), icon: "i-material-symbols-edit-outline", onSelect: () => editFolder(menu) }];
  const sorting: DropdownMenuItem[] = [
    { label: t("screens.label.sorting"), type: "label" },
    {
      label: t("screens.label.sort_name"),
      type: "checkbox",
      checked: order === "name",
      onSelect: () => void props.layout.change({ kind: "sort", folder: id, order: "name" })
    },
    {
      label: t("screens.label.sort_own"),
      type: "checkbox",
      checked: order === "own",
      onSelect: () => void props.layout.change({ kind: "sort", folder: id, order: "own", shown: apps })
    }
  ];
  const dropping: DropdownMenuItem[] = isDefaultFolder(id)
    ? []
    : [{ label: t("common.action.delete"), icon: "i-material-symbols-delete-outline", color: "error", onSelect: () => void dropFolder(menu) }];

  return [styling, sorting, dropping].filter((group) => group.length > 0);
}

const surface = useTemplateRef<HTMLElement>("surface");
const menu = useTemplateRef<{ openAt: (acts: ContextMenuItem[][], at: { x: number; y: number }) => void }>("menu");
const lift = useHeldMenuLift();

useHoldMenu({ surface: () => surface.value });

function appActs(app: string): ContextMenuItem[][] {
  const holding = props.menus.folders.find((one) => one.items.some((item) => item.to === app));
  const hidden = holding === undefined;

  return [
    [
      {
        label: t(hidden ? "screens.action.unhide_app" : "screens.action.hide_app"),
        icon: hidden ? "i-material-symbols-visibility-outline" : "i-material-symbols-visibility-off-outline",
        onSelect: () => void props.layout.change({ kind: "hide-app", app, hidden: !hidden })
      },
      {
        label: t("screens.action.move_to_folder"),
        icon: "i-material-symbols-drive-file-move-outline",
        children: [
          [
            // Every folder of the arrangement, one that shows no app among them.
            ...props.layout.value.value.appFolders
              .filter((folder) => folder.id !== holding?.folder.id)
              .map((folder) => ({
                label: folderName(t, folder),
                icon: "i-material-symbols-folder",
                onSelect: () => void props.layout.change({ kind: "move-app", app, folder: folder.id })
              }))
          ],
          [{ label: t("screens.action.folder_new"), icon: "i-material-symbols-create-new-folder-outline", onSelect: () => newFolder(app) }]
        ]
      }
    ]
  ];
}

// A right press over the apps, or the held finger's: the app's menu where the press landed on an app's row.
function ask(event: MouseEvent): void {
  if (event.defaultPrevented) return;

  const app = (event.target as Element | null)?.closest("[data-app-row]")?.getAttribute("data-app-row");

  if (app === null || app === undefined || !props.layout.known.value) return;

  event.preventDefault();
  menu.value?.openAt(appActs(app), { x: event.clientX, y: event.clientY });
}
</script>
