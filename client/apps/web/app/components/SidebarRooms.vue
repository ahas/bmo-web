<!-- The sidebar's rooms under their heading (docs/web.md, 「Sidebar」): moving lists keyed by each room's own
     address, so a room a message lifts up the list slides there from where it stood and the rooms it passes slide
     down. The menu keys its rows by their position, which would hand one room's row to the next as the order changes,
     so each room is a menu of its own one entry in a row of a moving list, and the rooms stand together under one
     navigation landmark. A room's row is a part of its own, drawn again only when its entry changed.

     The rooms stand in runs. First the rooms the administrator pinned for everyone, in the order the receiver keeps
     for the whole deployment. Then the rooms the reader pinned for themselves, under the pinned heading and in the
     reader's own order. Under those stand the groups the reader made of rooms, each a head with its rooms under it,
     and then the rooms in no group, both in the order the room list stands them in. The reader's runs are one sortable
     list, so a row carried by its handle into the pinned run is pinned where it lands, one carried into a group or out
     of it moves there, and one let go on a room in no group makes a group of the two (「Changing an order」). Folded to
     icons, an open group stands its rooms and a closed one a single mark that opens them beside it. Where nothing is
     pinned the run is one line saying so, which is where the first pin lands. Where every unpinned room is in a group,
     a wordless place under the groups takes a room out of its group; it shows only while a row is carried. One line
     parts the pinned run from what stands below, as the rows say (`#shared/pinned-rooms`'s `roomRuns`). -->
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
      <!-- The rooms the administrator pinned for everyone stand first, in the receiver's own order; no reader carries
           them, so they are a moving list of their own above the reader's runs. -->
      <MovingList v-if="shared.length > 0" tag="div" class="flex flex-col">
        <div v-for="room in shared" :key="String(room.to)" class="flex min-w-0 items-center">
          <ArrangeHandle :shown="arranging && carriable" />
          <SidebarRoom class="min-w-0 flex-1" :room="room" :collapsed="collapsed" />
        </div>
      </MovingList>
      <div v-if="headed">
        <UNavigationMenu as="div" :items="[{ label: pinnedHeading, type: 'label' }]" :collapsed="collapsed" orientation="vertical" />
      </div>
      <!-- A read of the reader's pins that failed says so under their heading, the pins last read standing beneath it.
           Folded to pictures there is no room for its words, so the refresh stands alone and names them. Where no read
           ever answered no pinned row stands, so the line that parts the runs stands under what is said. -->
      <div v-if="failing" :class="pinned.known.value ? 'pb-1' : ['mb-2 border-b-2 border-default', CLOSING_ROW]">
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
      <!-- One sortable list over both of the reader's runs and the rows of an empty run, so a room carried across the
           boundary keeps its own key and slides to its new place rather than folding away and unfolding there
           (「Motion」, 「Changing an order」). The row of an empty run is a place a carry lands on and no room to carry,
           so it stands no handle. The landing place under the groups keeps its height for the list to measure as a
           carry starts, and at rest its own margin takes that height back, clipped so nothing scrolls to it. -->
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
            v-if="row.kind === 'none' && row.landing"
            class="h-8 rounded-md border border-dashed"
            :class="carrying ? 'border-default' : 'border-transparent'"
            aria-hidden="true"
          />
          <div
            v-else-if="row.kind === 'none'"
            class="flex min-w-0 items-center"
            :class="[row.parts ? PARTING_LINE : '', row.closes ? CLOSING_ROW : '']"
          >
            <ArrangeHandle :shown="arranging && carriable" />
            <!-- The line stands as a room's row does, with the room a picture would take left empty, so its words
                 begin in the same column as the room names above and below it. -->
            <p class="flex min-w-0 flex-1 items-center gap-1.5 px-2.5 py-1.5 text-sm text-muted">
              <span class="size-5 shrink-0" aria-hidden="true" />
              <span class="truncate">{{ row.label }}</span>
            </p>
          </div>
          <div
            v-else-if="row.kind === 'group'"
            class="flex min-w-0 items-center"
            :class="[row.parts ? PARTING_LINE : '', row.closes ? CLOSING_ROW : '']"
          >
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
          <div
            v-else
            class="flex min-w-0 items-center"
            :class="[row.parts ? PARTING_LINE : '', row.closes ? CLOSING_ROW : '']"
          >
            <ArrangeHandle :shown="arranging && carriable" :index="index" />
            <SidebarRoom class="min-w-0 flex-1" :class="row.grouped && !collapsed ? 'ps-3' : ''" :room="row.room" :collapsed="collapsed" />
          </div>
        </template>
      </SortableList>
      <!-- A carry that pins a room or lets one go changes nothing a reader of the screen hears otherwise, so the
           list says which it was. -->
      <p class="sr-only" role="status" aria-live="polite">{{ said }}</p>
    </RoomRowMenu>
    <FolderDialog v-model:asked="asked" />
  </nav>
</template>

<script setup lang="ts">
import { carriedChange, joinedChange, pinnedRuns, roomOfAddress, roomRuns } from "#shared/pinned-rooms";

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
import type { RoomCarry, RoomPlace } from "#shared/pinned-rooms";
import type { RoomGroup } from "#shared/sidebar-layout";
import type { ReadFailure } from "~/domain/events";
import type { AskedFolder } from "~/domain/folder-dialog";
import type { SidebarLayoutBook } from "~/domain/sidebar-layout-book";

// The line that parts the two runs, in the theme's border colour and twice the hairline's width so the runs read
// apart. It is the first rest row's own top line, with room under it inside that row, and the last pinned row keeps
// the room above it inside its own box, so the rows stay edge to edge and no point between the runs is a strip a
// carry lands nowhere on (docs/web.md, 「Sidebar」).
const PARTING_LINE = "border-t-2 border-default pt-2";
const CLOSING_ROW = "pb-2";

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
const pinnedHeading = computed(() => t("screens.label.pinned_rooms"));
const pinnedNone = computed(() => t("screens.label.pinned_rooms_none"));
const pinsFailed = computed(() => t("screens.error.pinned_rooms_failed"));
const restNone = computed(() => t("screens.label.unpinned_rooms_none"));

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

// The rooms, those pinned for everyone and the reader's own pins, which every row below is drawn from, and what is
// said above them of a read that failed: all of it stands still while a row is in the reader's hand, whatever is read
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
// The reader's two runs as room numbers.
const cut = computed(() => pinnedRuns(numbers.value, stood.value.pins));
// A row is carried only while the sidebar stands open and the reader's own order is known: folded to icons a row is
// its picture alone, with no room for a handle beside it, and a carry before the order has answered would land a row
// in a list cut where it is not.
const carriable = computed(() => !props.collapsed && pinned.known.value);

const isOpen = (id: string) => isUnfolded(stood.value.folds, id);

const runs = computed(() =>
  roomRuns(
    cut.value.pinned,
    cut.value.rest,
    { collapsed: props.collapsed, reading: !pinned.known.value },
    stood.value.groups.map((group) => ({ id: group.id, rooms: group.rooms, open: isOpen(group.id) }))
  )
);
// Whether the reader's pinned run stands its heading, which what is said of a failed read stands under too.
const headed = computed(() => failing.value || runs.value.some((row) => row.kind === "head"));

// One row of the sortable list as the screen draws it: a group's head, a room, or the row of a run that holds no
// room (a line saying so, or the wordless landing place under the groups), each with its own words and its own key,
// and the place it holds. A room's row is keyed by its own address whichever run it stands in, so crossing a boundary
// slides it.
type ListRow = { key: string; label: string; parts: boolean; closes: boolean; place: RoomPlace } & (
  | { kind: "none"; landing: boolean }
  | { kind: "group"; group: RoomGroup; count: number; rooms: NavigationMenuItem[] }
  | { kind: "room"; room: NavigationMenuItem; grouped: boolean }
);

// The rooms standing in a group: those of it the list holds that the reader has not pinned.
function roomsOf(group: RoomGroup): NavigationMenuItem[] {
  const held = new Set(group.rooms);

  return cut.value.rest.flatMap((number) => (held.has(number) ? (numbered.value.get(number) ?? []) : []));
}

const listRows = computed<ListRow[]>(() =>
  runs.value.flatMap((row): ListRow[] => {
    if (row.kind === "head") return [];

    const drawn = { parts: row.parts, closes: row.closes, place: row };

    if (row.kind === "none") {
      const ofPinned = row.run === "pinned";
      // With every unpinned room in a group, the place under them is where a room leaves its group.
      const landing = !ofPinned && stood.value.groups.length > 0;
      const words = ofPinned ? pinnedNone.value : restNone.value;

      return [{ ...drawn, kind: "none", key: ofPinned ? "pinned-none" : "rest-none", label: landing ? "" : words, landing }];
    }

    if (row.kind === "group") {
      const group = stood.value.groups.find((one) => one.id === row.group);

      if (group === undefined) return [];

      const rooms = roomsOf(group);
      const count = rooms.reduce((sum, room) => sum + Number(room.unread ?? 0), 0);

      return [{ ...drawn, kind: "group", key: `group:${group.id}`, label: groupName(t, group), group, count, rooms }];
    }

    const room = numbered.value.get(row.room);

    return room === undefined
      ? []
      : [{ ...drawn, kind: "room", key: String(room.to), label: String(room.label), room, grouped: !row.pinned && row.group !== null }];
  })
);
const places = computed(() => listRows.value.map((row) => row.place));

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

// What a carry or a join changes, the arrangement first and the pins in the same moment, so the row stands where it
// was set down; and the word for a room pinned, let go or grouped, which a reader of the screen has nothing else to
// tell it by.
function made(change: RoomCarry, room: number | null): Promise<void> {
  const name = room === null ? "" : String(numbered.value.get(room)?.label ?? "");
  const { layout, pin } = change;

  if (pin !== undefined && pin.pinned !== cut.value.pinned.includes(pin.room)) {
    said.value = t(pin.pinned ? "screens.status.room_pinned" : "screens.status.room_unpinned", { name });
  }

  if (layout?.kind === "group-room") {
    const group = stood.value.groups.find((one) => one.id === layout.group);

    said.value = group === undefined ? t("screens.status.room_ungrouped", { name }) : t("screens.status.room_grouped", { name, group: groupName(t, group) });
  }

  if (layout !== undefined) void props.layout.change(layout);
  if (pin !== undefined) void pinned.change(pin);

  if (layout?.kind === "add-group") {
    setFold(layout.id, true);
    asked.value = askedNewGroup(t, props.layout, layout.id);
  }

  return nextTick();
}

function roomAt(at: number): number | null {
  const place = places.value[at];

  return place?.kind === "room" ? place.room : null;
}

function carried(from: number, to: number): Promise<void> | undefined {
  const change = carriedChange(places.value, from, to);

  // Nothing of a group is changed before the reader's arrangement is known.
  if (change === null || (change.layout !== undefined && !props.layout.known.value)) return undefined;

  return made(change, roomAt(from));
}

function joinOf(from: number, onto: number): RoomCarry | null {
  return props.layout.known.value ? joinedChange(places.value, from, onto, newFolderId) : null;
}

function joins(row: ListRow, onto: ListRow): boolean {
  return joinOf(listRows.value.indexOf(row), listRows.value.indexOf(onto)) !== null;
}

function joined(from: number, onto: number): Promise<void> | undefined {
  const change = joinOf(from, onto);

  return change === null ? undefined : made(change, roomAt(from));
}
</script>
