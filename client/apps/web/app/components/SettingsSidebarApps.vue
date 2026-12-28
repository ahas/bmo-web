<!-- The apps of the sidebar section: every folder with every app of it, the hidden ones among them, so each is carried,
     moved, shown or hidden here. -->
<template>
  <div class="flex flex-col gap-2 pt-3">
    <SortableList
      :items="rows"
      :item-key="(row: Row) => row.key"
      :item-label="(row: Row) => row.label"
      tag="div"
      item-tag="div"
      filling="unfolds"
      list-class="flex flex-col"
      @carry="hold"
      @move="carried"
    >
      <template #row="{ item: row, index }">
        <div v-if="row.kind === 'folder'" class="flex min-h-10 min-w-0 items-center gap-2 pt-3">
          <SortableHandle :index="index" />
          <UIcon name="i-material-symbols-folder" class="size-5 shrink-0" :class="folderTone(row.held.colour)" />
          <span class="min-w-0 flex-1 truncate text-sm font-semibold text-highlighted">{{ row.label }}</span>
          <ChoiceSelect
            :model-value="row.held.order"
            :items="orders"
            value-key="value"
            class="w-28 shrink-0"
            :aria-label="$t('screens.aria.folder_sorting', { name: row.label })"
            @update:model-value="(order: AppOrder) => sort(row.held, order)"
          />
          <IconButton size="sm" icon="i-material-symbols-edit-outline" :label="$t('screens.action.folder_edit')" @click="edit(row.held, row.label)" />
          <IconButton
            v-if="!isDefaultFolder(row.folder)"
            size="sm"
            color="error"
            icon="i-material-symbols-delete-outline"
            :label="$t('common.action.delete')"
            @click="void drop(row.folder, row.label)"
          />
          <span v-else class="hidden size-7 shrink-0 sm:block" aria-hidden="true" />
        </div>
        <div v-else class="flex min-h-10 min-w-0 items-center gap-2">
          <SortableHandle :index="index" />
          <UIcon :name="row.icon" class="size-5 shrink-0 text-muted" />
          <span class="min-w-0 flex-1 truncate text-sm">{{ row.label }}</span>
          <ChoiceSelect
            :model-value="row.folder"
            :items="folderItems"
            value-key="value"
            class="w-34 shrink-0"
            :aria-label="$t('screens.aria.app_folder', { name: row.label })"
            @update:model-value="(folder: string) => void layout.change({ kind: 'move-app', app: row.app, folder })"
          />
          <USwitch
            :model-value="!hidden.has(row.app)"
            :aria-label="$t('screens.aria.show_named', { name: row.label })"
            @update:model-value="(shown: boolean) => void layout.change({ kind: 'hide-app', app: row.app, hidden: !shown })"
          />
        </div>
      </template>
    </SortableList>
    <div class="flex justify-end">
      <UButton color="neutral" variant="ghost" icon="i-material-symbols-create-new-folder-outline" :label="$t('screens.action.folder_new')" @click="create" />
    </div>
    <FolderDialog v-model:asked="asked" />
  </div>
</template>

<script setup lang="ts">
import { arrangedApps, carriedSidebarChange, isDefaultFolder } from "#shared/sidebar-layout";

import { useAdministrator } from "~/domain/access";
import { useCarryHold } from "~/domain/carry-hold";
import { useConfirm } from "~/domain/confirm";
import { useConsoleScreens } from "~/domain/console-screens";
import { newFolderId } from "~/domain/folder-dialog";
import { folderTone } from "~/domain/folder-colours";
import { useListedScreens } from "~/domain/listed-screens";
import { namedBy } from "~/domain/own-screen-names";
import { useReadScreenNames } from "~/domain/own-screen-readings";
import { folderName } from "~/domain/screens";

import type { AppFolder, AppOrder, DefaultFolder, SidebarRow } from "#shared/sidebar-layout";
import type { AskedFolder } from "~/domain/folder-dialog";
import type { SidebarLayoutBook } from "~/domain/sidebar-layout-book";

const props = defineProps<{ layout: SidebarLayoutBook }>();

const { t } = useI18n();
const askFirst = useConfirm();
const administrator = useAdministrator();
const bundles = useConsoleScreens();
const screens = useListedScreens(bundles, administrator);
const readNames = useReadScreenNames(() => bundles.value);

const apps = computed(() => {
  const named = namedBy(t, readNames.value);
  const collator = new Intl.Collator("en");

  return screens.value
    .flatMap((screen) =>
      screen.section === "account" ? [] : [{ to: screen.to, section: screen.section as DefaultFolder, label: named(screen.label), icon: screen.icon }]
    )
    .sort((one, other) => collator.compare(one.label, other.label));
});

const { value: stood, hold } = useCarryHold(() => ({ layout: props.layout.value.value, apps: apps.value }));
const hidden = computed(() => new Set(stood.value.layout.hiddenApps));
// Every app in its folder, the hidden ones too.
const folders = computed(() => arrangedApps({ ...stood.value.layout, hiddenApps: [] }, stood.value.apps).folders);

type Row = SidebarRow & { key: string; label: string } & ({ kind: "folder"; held: AppFolder } | { kind: "app"; icon: string });

const rows = computed<Row[]>(() =>
  folders.value.flatMap(({ folder, apps: held }): Row[] => [
    { kind: "folder", folder: folder.id, key: `folder:${folder.id}`, label: folderName(t, folder), held: folder },
    ...held.map((app): Row => ({ kind: "app", folder: folder.id, app: app.to, key: `app:${app.to}`, label: app.label, icon: app.icon }))
  ])
);

const orders = computed(() => [
  { value: "name" as const, label: t("screens.label.sort_name") },
  { value: "own" as const, label: t("screens.label.sort_own") }
]);
const folderItems = computed(() => folders.value.map(({ folder }) => ({ value: folder.id, label: folderName(t, folder) })));

function shownIn(id: string): string[] {
  return folders.value.find((one) => one.folder.id === id)?.apps.map((app) => app.to) ?? [];
}

function carried(from: number, to: number): Promise<void> | undefined {
  const drawn = folders.value.map(({ folder }) => ({ id: folder.id, order: folder.order, open: true, apps: shownIn(folder.id) }));
  const change = carriedSidebarChange(rows.value, drawn, from, to);

  if (change === null) return undefined;

  void props.layout.change(change);

  return nextTick();
}

function sort(folder: AppFolder, order: AppOrder): void {
  if (order === folder.order) return;

  void props.layout.change(order === "name" ? { kind: "sort", folder: folder.id, order } : { kind: "sort", folder: folder.id, order, shown: shownIn(folder.id) });
}

const asked = ref<AskedFolder | null>(null);

function edit(folder: AppFolder, name: string): void {
  const { id, colour } = folder;

  asked.value = {
    title: t("screens.title.folder_edit"),
    stands: true,
    name: folder.name,
    colour,
    ...(isDefaultFolder(id) ? { fallback: folderName(t, { ...folder, name: null }) } : {}),
    save: (renamed, recoloured) => void props.layout.change({ kind: "restyle", list: "appFolders", id, name: renamed, colour: recoloured })
  };
}

function create(): void {
  asked.value = {
    title: t("screens.title.folder_new"),
    stands: false,
    name: null,
    colour: "sky",
    save: (name, colour) => void props.layout.change({ kind: "add-folder", id: newFolderId(), name, colour, apps: [] })
  };
}

async function drop(id: string, name: string): Promise<void> {
  const going = await askFirst({ title: t("screens.title.folder_delete"), item: name, effect: t("screens.message.folder_delete"), confirm: t("common.action.delete") });

  if (going) await props.layout.change({ kind: "drop", list: "appFolders", id });
}
</script>
