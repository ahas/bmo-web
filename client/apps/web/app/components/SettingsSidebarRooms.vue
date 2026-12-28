<!-- The rooms of the sidebar section: the reader's groups with their rooms, pinned ones marked, then the rooms in no
     group. A room is put in a group by its choice or by carrying it; the rooms pinned for everyone stand first and
     take no group. -->
<template>
  <div class="flex flex-col gap-2 pt-3">
    <ContentSkeleton v-if="listInitial" :rows="3" list-class="flex flex-col" :label="$t('screens.status.rooms_loading')">
      <div class="flex h-10 items-center gap-2">
        <SkeletonBar class="size-5 shrink-0 rounded-sm" />
        <SkeletonBar class="h-4 w-32" />
      </div>
    </ContentSkeleton>
    <FailedRead v-else-if="listStatus === 'error'" class="py-3" :message="$t('screens.error.rooms_failed')" :reading="false" @retry="void refreshNuxtData('rooms')" />
    <SortableList
      v-else
      :items="rows"
      :item-key="(row: Row) => row.key"
      :item-label="(row: Row) => row.label"
      :movable="(row: Row) => row.kind !== 'everyone'"
      tag="div"
      item-tag="div"
      filling="unfolds"
      list-class="flex flex-col"
      @carry="hold"
      @move="carried"
    >
      <template #row="{ item: row, index }">
        <div v-if="row.kind === 'group'" class="flex min-h-10 min-w-0 items-center gap-2 pt-3">
          <SortableHandle :index="index" />
          <UIcon name="i-material-symbols-folder" class="size-5 shrink-0" :class="folderTone(row.group.colour)" />
          <span class="min-w-0 flex-1 truncate text-sm font-semibold text-highlighted">{{ row.label }}</span>
          <IconButton size="sm" icon="i-material-symbols-edit-outline" :label="$t('screens.action.group_edit')" @click="edit(row.group)" />
          <IconButton size="sm" color="error" icon="i-material-symbols-delete-outline" :label="$t('common.action.delete')" @click="void drop(row.group)" />
        </div>
        <div v-else-if="row.kind === 'loose'" class="pt-3">
          <div class="flex min-h-10 min-w-0 items-center gap-2">
            <SortableHandle />
            <span class="min-w-0 flex-1 truncate text-sm font-semibold text-muted">{{ row.label }}</span>
          </div>
          <EmptyState v-if="row.empty" class="py-2" :text="$t('screens.label.ungrouped_rooms_none')" />
        </div>
        <div v-else class="flex min-h-10 min-w-0 items-center gap-2">
          <SortableHandle :index="index" />
          <span class="min-w-0 flex-1 truncate text-sm">{{ row.label }}</span>
          <UIcon v-if="row.pinned" name="i-material-symbols-keep-outline" class="size-5 shrink-0 text-muted" role="img" :aria-label="$t('screens.label.pinned_rooms')" />
          <ChoiceSelect
            v-if="row.kind === 'room'"
            :model-value="row.holding"
            :items="groupItems"
            value-key="value"
            class="w-36 shrink-0"
            :aria-label="$t('screens.aria.room_group', { name: row.label })"
            @update:model-value="(group: string) => put(row.room, group)"
          />
        </div>
      </template>
    </SortableList>
    <div class="flex justify-end">
      <UButton color="neutral" variant="ghost" icon="i-material-symbols-create-new-folder-outline" :label="$t('screens.action.group_new')" @click="create" />
    </div>
    <FolderDialog v-model:asked="asked" />
  </div>
</template>

<script setup lang="ts">
import { useInitialRead } from "bmo-ui/app/domain/loading";

import { carriedChange, roomRuns } from "#shared/pinned-rooms";

import { useCarryHold } from "~/domain/carry-hold";
import { useConfirm } from "~/domain/confirm";
import { newFolderId } from "~/domain/folder-dialog";
import { folderTone } from "~/domain/folder-colours";
import { useOwnPinnedRooms } from "~/domain/pinned-rooms";
import { askedGroup, groupName } from "~/domain/room-groups";
import { useHeldRoomList } from "~/domain/room-list";

import type { RoomPlace } from "#shared/pinned-rooms";
import type { RoomGroup } from "#shared/sidebar-layout";
import type { AskedFolder } from "~/domain/folder-dialog";
import type { SidebarLayoutBook } from "~/domain/sidebar-layout-book";

// The choice that stands for no group.
const NONE = "none";

const props = defineProps<{ layout: SidebarLayoutBook }>();

const { t } = useI18n();
const askFirst = useConfirm();
const { data: listed, status: listStatus } = useHeldRoomList();
const listInitial = useInitialRead(listStatus);
const pinned = useOwnPinnedRooms();

const { value: stood, hold } = useCarryHold(() => ({
  rooms: listed.value ?? [],
  pins: pinned.rooms.value,
  groups: props.layout.value.value.roomGroups
}));

type Row = { key: string; label: string } & (
  | { kind: "everyone"; pinned: true }
  | { kind: "group"; group: RoomGroup; place: RoomPlace }
  | { kind: "loose"; place: RoomPlace; empty: boolean }
  | { kind: "room"; room: number; holding: string; pinned: boolean; place: RoomPlace }
);

const titles = computed(() => new Map(stood.value.rooms.map((room) => [room.chatId, room.title])));
const everyone = computed<Row[]>(() =>
  stood.value.rooms.filter((room) => room.pinned).map((room) => ({ kind: "everyone", key: `everyone:${room.chatId}`, label: room.title, pinned: true }))
);

// The reader's own pins are marked where their group holds them, so the runs are cut with none of them set apart. The
// line for the rooms in no group always stands, a place to carry a room out of its group to.
const arranged = computed<Row[]>(() => {
  const rooms = stood.value.rooms.filter((room) => !room.pinned).map((room) => room.chatId);
  const groups = stood.value.groups.map((group) => ({ id: group.id, rooms: group.rooms, open: true }));
  const grouped = new Set(groups.flatMap((group) => group.rooms));
  const places: RoomPlace[] = roomRuns([], rooms, { collapsed: false, reading: false }, groups).flatMap((row) =>
    row.kind === "head" || row.kind === "none" ? [] : [row]
  );
  const loose: RoomPlace = { kind: "none", run: "rest", place: 0, parts: false, closes: false };
  const from = places.findIndex((row) => row.kind === "room" && !grouped.has(row.room));
  const drawn = places.toSpliced(from === -1 ? places.length : from, 0, loose);

  return drawn.flatMap((place): Row[] => {
    if (place.kind === "none") return [{ kind: "loose", key: "loose", label: t("screens.label.ungrouped"), place, empty: from === -1 }];

    if (place.kind === "group") {
      const group = stood.value.groups.find((one) => one.id === place.group);

      return group === undefined ? [] : [{ kind: "group", key: `group:${group.id}`, label: groupName(t, group), group, place }];
    }

    return [
      {
        kind: "room",
        key: `room:${place.room}`,
        label: titles.value.get(place.room) ?? String(place.room),
        room: place.room,
        holding: place.group ?? NONE,
        pinned: stood.value.pins.includes(place.room),
        place
      }
    ];
  });
});
const rows = computed<Row[]>(() => [...everyone.value, ...arranged.value]);

const groupItems = computed(() => [
  { value: NONE, label: t("common.label.none") },
  ...stood.value.groups.map((group) => ({ value: group.id, label: groupName(t, group) }))
]);

function put(room: number, group: string): void {
  void props.layout.change({ kind: "group-room", room, group: group === NONE ? null : group });
}

function carried(from: number, to: number): Promise<void> | undefined {
  const skipped = everyone.value.length;
  const places = arranged.value.flatMap((row) => (row.kind === "everyone" ? [] : [row.place]));
  const change = carriedChange(places, from - skipped, to - skipped);

  if (change?.layout === undefined) return undefined;

  void props.layout.change(change.layout);

  return nextTick();
}

const asked = ref<AskedFolder | null>(null);

function edit(group: RoomGroup): void {
  asked.value = askedGroup(t, props.layout, group, "screens.title.group_edit");
}

function create(): void {
  asked.value = {
    title: t("screens.title.group_new"),
    stands: false,
    name: null,
    colour: "sky",
    fallback: t("screens.label.room_group"),
    save: (name, colour) => void props.layout.change({ kind: "add-group", id: newFolderId(), name, colour, rooms: [] })
  };
}

async function drop(group: RoomGroup): Promise<void> {
  const going = await askFirst({
    title: t("screens.title.group_delete"),
    item: groupName(t, group),
    effect: t("screens.message.group_delete"),
    confirm: t("common.action.delete")
  });

  if (going) await props.layout.change({ kind: "drop", list: "roomGroups", id: group.id });
}
</script>
