<!-- The sidebar's rooms under their heading (docs/web.md, 「Sidebar」): moving lists keyed by each room's own
     address, so a room a message lifts up the list slides there from where it stood and the rooms it passes slide
     down. The menu keys its rows by their position, which would hand one room's row to the next as the order changes,
     so each room is a menu of its own one entry in a row of a moving list, and the rooms stand together under one
     navigation landmark. A room's row is a part of its own, drawn again only when its entry changed.

     The rooms stand in two runs, parted by one line where both hold something. Above it, with no heading and named as
     one group, stand the rooms the administrator pinned for everyone, in the order the receiver keeps for the whole
     deployment, then the rooms the reader pinned for themselves, a sortable list in the reader's own order; while the
     list is being arranged each of those stands behind its handle and the control that unpins it. Below stand the
     groups the reader made of rooms, each a head with its rooms under it, and then the rooms in no group, both in the
     order the room list stands them in. They are a second sortable list, so no row is carried between the runs: a room
     carried into a group or out of it moves there, and one let go on a room in no group makes a group of the two
     (「Changing an order」). Folded to icons, an open group stands its rooms and a closed one a single mark that opens
     them beside it. A run that holds nothing says nothing. Where every unpinned room is in a group, a wordless place
     under the groups takes a room out of its group; it shows only while a row is carried. -->
<template>
  <nav :aria-label="heading" class="flex flex-col" @click.capture="stayWhileArranging">
    <div class="flex items-center">
      <UNavigationMenu as="div" class="min-w-0 flex-1" :items="[{ label: heading, type: 'label' }]" :collapsed="collapsed" orientation="vertical" />
      <!-- Beside the heading, the heading's grey icon at every width: the new chat button, a chooser between the
           ways the reader may bring a room in where they have more than one, and the one way itself where they have
           one. -->
      <div v-if="!collapsed && ways.length > 0" class="me-1 flex">
        <UDropdownMenu v-if="ways.length > 1" :items="chooser" :content="chooserMenu">
          <IconButton size="xs" icon="i-material-symbols-add-comment-outline" :label="newChat" />
        </UDropdownMenu>
        <IconButton v-else size="xs" icon="i-material-symbols-add-comment-outline" :label="newChat" @click="ways[0]!.act()" />
      </div>
    </div>
    <!-- Each row carries its room's number, which a right press or a held finger on it asks the room's menu for. -->
    <RoomRowMenu v-if="stood.rooms.length > 0 || (!listInitial && stood.groups.length > 0)">
      <!-- The pinned run. The reader's own list stays mounted while empty, taking no room, so a first pin unfolds and a
           last one folds; the group, its name and the line under it stand only where the run holds something, the
           line's room closing and opening in the rows' own movement. -->
      <div
        class="flex flex-col border-default transition-[margin,padding,border-width] duration-(--bmo-motion-unfold) ease-(--bmo-ease-move) motion-reduce:transition-none"
        :class="parted ? 'mb-2 border-b-2 pb-2' : ''"
        :role="pinnedStands ? 'group' : undefined"
        :aria-label="pinnedStands ? $t('screens.label.pinned_rooms') : undefined"
      >
        <!-- The rooms the administrator pinned for everyone stand first, in the receiver's own order; no reader carries
             them or lets them go, so they keep the room of the handle and its control empty. -->
        <MovingList v-if="shared.length > 0" tag="div" class="flex flex-col">
          <div v-for="room in shared" :key="String(room.to)" class="flex min-w-0 items-center">
            <ArrangeHandle :shown="arranging && carriable">
              <span class="size-6 shrink-0" aria-hidden="true" />
            </ArrangeHandle>
            <SidebarRoom class="min-w-0 flex-1" :room="room" :collapsed="collapsed" />
          </div>
        </MovingList>
        <!-- A read of the reader's pins that failed says so above them, the pins last read standing beneath it. Folded
             to pictures there is no room for its words, so the refresh stands alone and names them. -->
        <div v-if="failing" :class="pinned.known.value ? 'pb-1' : ''">
          <IconButton
            v-if="collapsed && standingFailure.shown.value"
            size="sm"
            color="error"
            icon="i-material-symbols-refresh"
            :label="pinsFailed"
            :loading="pinned.reading.value"
            @click="pinned.read()"
          />
          <ReadFailure v-else-if="!collapsed" :failure="standingFailure" :message="pinsFailed" :reading="pinned.reading.value" @retry="pinned.read()" />
        </div>
        <SortableList
          :items="pinnedRows"
          :item-key="(row: PinnedRow) => row.key"
          :item-label="(row: PinnedRow) => row.label"
          :movable="() => carriable"
          tag="div"
          item-tag="div"
          filling="unfolds"
          folding="together"
          list-class="flex flex-col"
          @carry="hold"
          @move="carriedPin"
        >
          <template #row="{ item: row, index }">
            <div class="flex min-w-0 items-center">
              <ArrangeHandle :shown="arranging && carriable" :index="index">
                <IconButton
                  size="xs"
                  class="focus-inset"
                  icon="i-material-symbols-keep"
                  :label="$t('screens.action.unpin_room', { name: row.label })"
                  :data-unpin="row.key"
                  @click="unpin(row, $event)"
                />
              </ArrangeHandle>
              <SidebarRoom class="min-w-0 flex-1" :room="row.room" :collapsed="collapsed" />
            </div>
          </template>
        </SortableList>
      </div>
      <!-- The groups and the rooms in none. The landing place under the groups keeps its height for the list to measure
           as a carry starts, and at rest its own margin takes that height back, clipped so nothing scrolls to it. -->
      <div ref="below">
        <SortableList
          :items="listRows"
          :item-key="(row: ListRow) => row.key"
          :item-label="(row: ListRow) => row.label"
          :movable="() => carriable"
          :joins="joins"
          tag="div"
          item-tag="div"
          filling="unfolds"
          folding="together"
          :list-class="listClass"
          @carry="carry"
          @move="carried"
          @join="joined"
        >
          <template #row="{ item: row, index }">
            <div
              v-if="row.kind === 'none'"
              class="h-8 rounded-md border border-dashed"
              :class="carrying ? 'border-default' : 'border-transparent'"
              aria-hidden="true"
            />
            <div v-else-if="row.kind === 'group'" class="flex min-w-0 items-center">
              <ArrangeHandle :shown="arranging && carriable" :index="index" />
              <UNavigationMenu v-if="collapsed" class="min-w-0 flex-1" :items="[foldedGroup(row)]" collapsed tooltip popover orientation="vertical" />
              <SidebarFolderHead
                v-else
                class="min-w-0 flex-1"
                :name="row.label"
                :colour="row.group.colour"
                :count="row.count"
                :open="isOpen(row.group.id)"
                :acts="groupActs(row.group)"
                :menu-label="$t('screens.action.group_menu', { name: row.label })"
                @toggle="setFold(row.group.id, !isOpen(row.group.id))"
              />
            </div>
            <div v-else class="flex min-w-0 items-center">
              <ArrangeHandle :shown="arranging && carriable" :index="index" />
              <SidebarRoom class="min-w-0 flex-1" :class="row.grouped && !collapsed ? 'ps-3' : ''" :room="row.room" :collapsed="collapsed" />
            </div>
          </template>
        </SortableList>
      </div>
      <!-- A room let go or moved between groups changes nothing a reader of the screen hears otherwise, so the list
           says which it was. -->
      <p class="sr-only" role="status" aria-live="polite">{{ said }}</p>
    </RoomRowMenu>
    <FolderDialog v-model:asked="asked" />
  </nav>
</template>

<script setup lang="ts">
import { carriedChange, joinedChange, pinnedChange, pinnedRuns, roomOfAddress, roomRuns } from "#shared/pinned-rooms";

import { isUnfolded } from "~/domain/agents";
import { useAppFolds } from "~/domain/app-folds";
import { useCarryHold } from "~/domain/carry-hold";
import { useConfirm } from "~/domain/confirm";
import { newFolderId } from "~/domain/folder-dialog";
import { foldedFolder } from "~/domain/folded-folder";
import { COUNT_BADGE } from "~/domain/numbers";
import { askedGroup, askedNewGroup, groupName } from "~/domain/room-groups";
import { useReadFailure } from "~/domain/events";
import { useLivePinnedRooms, useOwnPinnedRooms } from "~/domain/pinned-rooms";
import { unreadLabel, useHeldRoomList } from "~/domain/room-list";
import { useSidebarArranging } from "~/domain/sidebar-arranging";
import { useInitialRead } from "bmo-ui/app/domain/loading";

import type { DropdownMenuItem, NavigationMenuItem } from "@nuxt/ui";
import type { RoomPlace } from "#shared/pinned-rooms";
import type { RoomGroup, SidebarChange } from "#shared/sidebar-layout";
import type { ReadFailure } from "~/domain/events";
import type { AskedFolder } from "~/domain/folder-dialog";
import type { SidebarLayoutBook } from "~/domain/sidebar-layout-book";

const props = withDefaults(
  defineProps<{
    // One entry per room, each with its own address, in the order the room list stands them in.
    rooms: NavigationMenuItem[];
    collapsed: boolean;
    // Whether the reader may add a room from a chat service, one of the new chat button's ways.
    addable?: boolean;
    // Whether the reader may open a group room in the console, a shared one among them, or come into a shared one,
    // ways of the new chat button.
    openable?: boolean;
    // The reader's own arrangement, which holds their room groups.
    layout: SidebarLayoutBook;
  }>(),
  { addable: false, openable: false }
);

const emit = defineEmits<{ add: []; open: []; share: []; join: [] }>();

const { t } = useI18n();
const heading = computed(() => t("common.label.room"));
const newChat = computed(() => t("room.title.new_chat"));
const pinsFailed = computed(() => t("screens.error.pinned_rooms_failed"));

// The menu hands the focus back to its button as it closes, which the dialog a choice opens would read as a press
// outside itself; so a menu closing on a choice leaves the focus where the dialog put it.
let chosen = false;

// Each way the reader may bring a room in, in the order they are reached for.
const ways = computed(() => [
  ...(props.addable ? [{ label: t("room.action.new_chat_add"), icon: "i-material-symbols-add-link", act: () => emit("add") }] : []),
  ...(props.openable
    ? [
        { label: t("room.action.new_chat_open"), icon: "i-material-symbols-group-add-outline", act: () => emit("open") },
        { label: t("room.action.new_chat_share"), icon: "i-material-symbols-hub-outline", act: () => emit("share") },
        { label: t("room.action.new_chat_join"), icon: "i-material-symbols-key-outline", act: () => emit("join") }
      ]
    : [])
]);

const chooser = computed<DropdownMenuItem[]>(() =>
  ways.value.map(({ label, icon, act }) => ({
    label,
    icon,
    onSelect: () => {
      chosen = true;
      act();
    }
  }))
);

const chooserMenu = {
  align: "end" as const,
  onCloseAutoFocus: (event: Event) => {
    if (chosen) event.preventDefault();

    chosen = false;
  }
};

// The rooms the administrator pinned for everyone, as the receiver's room list marks them.
const { data: listed, status: listStatus } = useHeldRoomList();
// A group stands without a room in it, but not before the rooms have first been read.
const listInitial = useInitialRead(listStatus);
const sharedNumbers = computed(() => new Set((listed.value ?? []).filter((room) => room.pinned).map((room) => room.chatId)));

// The reader's own pinned rooms, which this group both stands and writes.
const pinned = useOwnPinnedRooms();

useLivePinnedRooms(pinned);

const pinsFailure = useReadFailure({
  failed: () => pinned.failure.value !== null,
  reading: () => pinned.reading.value,
  reread: () => void pinned.read()
});

const askFirst = useConfirm();
const { folds, setFold } = useAppFolds();
const { arranging, stayWhileArranging } = useSidebarArranging();

// The rooms, those pinned for everyone and the reader's own pins, which every row is drawn from, and what is
// said of a read that failed: all of it stands still while a row is in the reader's hand, whatever is read
// or removed meanwhile.
const { value: stood, hold } = useCarryHold(() => ({
  rooms: props.rooms,
  shared: sharedNumbers.value,
  pins: pinned.rooms.value,
  groups: props.layout.value.value.roomGroups,
  folds: folds.value,
  failed: pinsFailure.shown.value,
  reconnecting: pinsFailure.reconnecting.value && !pinsFailure.saidAround.value
}));
// Whether a row is in the reader's hand.
const carrying = ref(false);

function carry(held: boolean): void {
  if (held) followLanding();

  carrying.value = held;
  hold(held);
}

// The landing place takes its height back as a carry starts, below the fold of a sidebar standing at its end. A carry
// by the pointer scrolls there itself; one by the keys is followed here, where the row above the place is in sight.
function followLanding(): void {
  const handle = document.activeElement;

  if (!handle?.matches("[data-sortable-handle]:focus-visible")) return;

  const landing = handle.closest("nav")?.querySelector("[data-sortable-key='rest-none']");
  const above = landing?.previousElementSibling;

  if (!landing || !above) return;

  const box = above.getBoundingClientRect();

  if (above.contains(document.elementFromPoint(box.left + box.width / 2, box.bottom - 1))) void nextTick(() => landing.scrollIntoView({ block: "nearest" }));
}

// Kept while loose rooms stand too, so the landing place folds in and out of the list with its margin.
const listClass = computed(() => [
  "flex flex-col",
  { "overflow-y-clip [&>[data-sortable-key=rest-none]]:-mb-8": !carrying.value && stood.value.groups.length > 0 }
]);
const standingFailure: ReadFailure = {
  shown: computed(() => stood.value.failed),
  reconnecting: computed(() => stood.value.reconnecting),
  saidAround: pinsFailure.saidAround
};
const failing = computed(() => stood.value.failed || (stood.value.reconnecting && !props.collapsed));

// Each room of the list by its own number, the shared pinned ones apart, and the numbers of the rest in the order
// the list stands them in.
const numbered = computed(() => {
  const held = new Map<number, NavigationMenuItem>();

  for (const room of stood.value.rooms) {
    const number = roomOfAddress(room.to);

    if (number !== null && !stood.value.shared.has(number)) held.set(number, room);
  }

  return held;
});
const shared = computed(() =>
  stood.value.rooms.filter((room) => {
    const number = roomOfAddress(room.to);

    return number !== null && stood.value.shared.has(number);
  })
);
const numbers = computed(() => [...numbered.value.keys()]);
// The reader's pins and every other room, as room numbers.
const cut = computed(() => pinnedRuns(numbers.value, stood.value.pins));
// A row is carried only while the sidebar stands open and the reader's own order is known: folded to icons a row is
// its picture alone, with no room for a handle beside it, and a carry before the order has answered would land a row
// in a list cut where it is not.
const carriable = computed(() => !props.collapsed && pinned.known.value);

const isOpen = (id: string) => isUnfolded(stood.value.folds, id);

const runs = computed(() =>
  roomRuns(
    cut.value.rest,
    { collapsed: props.collapsed, reading: !pinned.known.value },
    stood.value.groups.map((group) => ({ id: group.id, rooms: group.rooms, open: isOpen(group.id) }))
  )
);

// A pinned room's row, keyed by the room's own address.
interface PinnedRow {
  key: string;
  label: string;
  number: number;
  room: NavigationMenuItem;
}

const pinnedRows = computed<PinnedRow[]>(() =>
  cut.value.pinned.flatMap((number) => {
    const room = numbered.value.get(number);

    return room === undefined ? [] : [{ key: String(room.to), label: String(room.label), number, room }];
  })
);

// One row of the list under the pinned rooms as the screen draws it: a group's head, a room, or the wordless landing
// place under the groups, each with its own key and the place it holds. A room's row is keyed by its own address.
type ListRow = { key: string; label: string; place: RoomPlace } & (
  | { kind: "none" }
  | { kind: "group"; group: RoomGroup; count: number; rooms: NavigationMenuItem[] }
  | { kind: "room"; room: NavigationMenuItem; grouped: boolean }
);

// The rooms standing in a group: those of it the list holds that the reader has not pinned.
function roomsOf(group: RoomGroup): NavigationMenuItem[] {
  const held = new Set(group.rooms);

  return cut.value.rest.flatMap((number) => (held.has(number) ? (numbered.value.get(number) ?? []) : []));
}

const listRows = computed<ListRow[]>(() =>
  runs.value.flatMap((place): ListRow[] => {
    if (place.kind === "none") return [{ kind: "none", key: "rest-none", label: "", place }];

    if (place.kind === "group") {
      const group = stood.value.groups.find((one) => one.id === place.group);

      if (group === undefined) return [];

      const rooms = roomsOf(group);
      const count = rooms.reduce((sum, room) => sum + Number(room.unread ?? 0), 0);

      return [{ kind: "group", key: `group:${group.id}`, label: groupName(t, group), group, count, rooms, place }];
    }

    const room = numbered.value.get(place.room);

    return room === undefined ? [] : [{ kind: "room", key: String(room.to), label: String(room.label), room, grouped: place.group !== null, place }];
  })
);

// Whether the pinned run holds anything, and whether anything stands below it for the line to part it from.
const pinnedStands = computed(() => shared.value.length > 0 || failing.value || pinnedRows.value.length > 0);
const parted = computed(() => pinnedStands.value && listRows.value.length > 0);
// A closed group of the folded sidebar, its rooms opening beside it as the spread sidebar draws them.
function foldedGroup(row: ListRow & { kind: "group" }): NavigationMenuItem {
  const rooms = row.rooms.map((room): NavigationMenuItem => {
    const label = unreadLabel(Number(room.unread ?? 0));
    const entry = { label: room.label, to: room.to, avatar: room.avatar, active: room.active };

    return label === null ? entry : { ...entry, badge: { ...COUNT_BADGE, label, color: "primary" as const } };
  });

  return foldedFolder(t, { id: row.group.id, name: row.label, colour: row.group.colour, count: row.count }, rooms);
}

const asked = ref<AskedFolder | null>(null);

async function dropGroup(group: RoomGroup): Promise<void> {
  const going = await askFirst({
    title: t("screens.title.group_delete"),
    item: groupName(t, group),
    effect: t("screens.message.group_delete"),
    confirm: t("common.action.delete")
  });

  if (going) await props.layout.change({ kind: "drop", list: "roomGroups", id: group.id });
}

function groupActs(group: RoomGroup): DropdownMenuItem[][] {
  if (!props.layout.known.value) return [];

  const edit = () => {
    asked.value = askedGroup(t, props.layout, group, "screens.title.group_edit");
  };

  return [
    [{ label: t("screens.action.group_edit"), icon: "i-material-symbols-edit-outline", onSelect: edit }],
    [{ label: t("common.action.delete"), icon: "i-material-symbols-delete-outline", color: "error", onSelect: () => void dropGroup(group) }]
  ];
}

const said = ref("");

// What a carry or a join changes in the arrangement, and the word for a room moved between groups, which a reader of
// the screen has nothing else to tell it by.
function made(change: SidebarChange, room: number | null): Promise<void> {
  const name = room === null ? "" : String(numbered.value.get(room)?.label ?? "");

  if (change.kind === "group-room") {
    const group = stood.value.groups.find((one) => one.id === change.group);

    said.value = group === undefined ? t("screens.status.room_ungrouped", { name }) : t("screens.status.room_grouped", { name, group: groupName(t, group) });
  }

  void props.layout.change(change);

  if (change.kind === "add-group") {
    setFold(change.id, true);
    asked.value = askedNewGroup(t, props.layout, change.id);
  }

  return nextTick();
}

const places = computed(() => listRows.value.map((row) => row.place));

function roomAt(at: number): number | null {
  const place = places.value[at];

  return place?.kind === "room" ? place.room : null;
}

function carried(from: number, to: number): Promise<void> | undefined {
  const change = carriedChange(places.value, from, to);

  // Nothing of a group is changed before the reader's arrangement is known.
  if (change === null || !props.layout.known.value) return undefined;

  return made(change, roomAt(from));
}

function joinOf(from: number, onto: number): SidebarChange | null {
  return props.layout.known.value ? joinedChange(places.value, from, onto, newFolderId) : null;
}

function joins(row: ListRow, onto: ListRow): boolean {
  return joinOf(listRows.value.indexOf(row), listRows.value.indexOf(onto)) !== null;
}

function joined(from: number, onto: number): Promise<void> | undefined {
  const change = joinOf(from, onto);

  return change === null ? undefined : made(change, roomAt(from));
}

function carriedPin(from: number, to: number): Promise<void> | undefined {
  const change = pinnedChange(pinnedRows.value.map((row) => row.number), from, to);

  if (change === null) return undefined;

  void pinned.change(change);

  return nextTick();
}

const below = useTemplateRef<HTMLElement>("below");

/** Unpins a room and hands the focus to the next pinned row's control, else the previous one's. */
async function unpin(row: PinnedRow, event: Event): Promise<void> {
  // The desktop sidebar and the drawer may both stand, so the control is looked for in the pressed one's own landmark.
  const nav = (event.target as Element).closest("nav");
  const at = pinnedRows.value.findIndex((one) => one.key === row.key);
  const neighbour = pinnedRows.value[at + 1] ?? pinnedRows.value[at - 1];

  said.value = t("screens.status.room_unpinned", { name: row.label });
  void pinned.change({ room: row.number, pinned: false });
  await nextTick();

  // With no pin left, the first handle below: the folding row still stands above it for a moment.
  const target = neighbour === undefined
    ? below.value?.querySelector<HTMLElement>("[data-sortable-handle]")
    : nav?.querySelector<HTMLElement>(`[data-unpin="${CSS.escape(neighbour.key)}"]`);

  target?.focus();
}
</script>
