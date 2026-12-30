<template>
  <!-- What every look of a talk of several holds (docs/web.md, 「The talk of several」): the header, the seats, the words
       said and the controls; a look only arranges them. -->
  <div class="flex min-h-0 flex-col" :class="strip ? 'border-t border-default' : 'flex-1'" data-talk :data-talk-look="props.look">
    <header
      class="flex min-w-0 shrink-0 items-center gap-2 px-4"
      :class="strip ? 'pt-1' : 'bmo-window-inset pt-[calc(var(--bmo-safe-top)+0.75rem)] pb-2'"
    >
      <span class="min-w-0 truncate" :class="strip ? 'text-sm text-muted' : 'text-lg'">{{ props.title }}</span>
      <span class="shrink-0 text-sm text-muted tabular-nums">{{ $t("room.label.talk_count", { n: countText(sitting) }) }}</span>
      <span role="status" class="min-w-0 flex-1 truncate text-sm text-muted">{{ standing }}</span>
      <UDropdownMenu :items="lookItems">
        <UTooltip :text="$t('room.label.talk_look')">
          <UButton icon="i-material-symbols-grid-view-outline" color="neutral" variant="ghost" :aria-label="$t('room.label.talk_look')" />
        </UTooltip>
      </UDropdownMenu>
      <UTooltip v-if="props.shrinkable" :text="$t('room.action.live_shrink')">
        <UButton icon="i-material-symbols-close-fullscreen" color="neutral" variant="ghost" :aria-label="$t('room.action.live_shrink')" @click="emit('shrink')" />
      </UTooltip>
    </header>

    <div :class="strip ? 'shrink-0 px-2' : 'flex min-h-0 flex-1 flex-col overflow-y-auto px-4'">
      <div
        :class="{
          'my-auto grid w-full max-w-5xl shrink-0 grid-cols-2 gap-2 self-center py-2 sm:grid-cols-4 sm:gap-3': props.look === 'tiles',
          'my-auto flex shrink-0 flex-col gap-4 py-2': props.look === 'rows',
          'flex gap-1 overflow-x-auto py-1': strip
        }"
      >
        <div v-for="(group, at) in groups" :key="at" :class="props.look === 'rows' ? 'flex flex-wrap justify-center gap-1 sm:gap-4' : 'contents'">
          <GroupSeatCard
            v-for="one in group"
            :key="one.seat"
            :look="props.look"
            :name="one.name"
            :note="seatNote(t, one)"
            :face="seatFace(props.avatars, props.faces, one)"
            :speaking="speaking.has(one.seat)"
            :muted="one.muted && !one.out"
            :deafened="one.deafened === true && !one.out"
            :unheard="one.seat !== props.state.seat && hearingOf(one).muted"
            :volume="hearingOf(one).volume"
            :unable="one.unable === true && !one.out"
            :away="one.out === true"
            :items="seatItems(one)"
            @menu="readLevel(one)"
            @volume="(volume) => emit('hear', one.seat, { volume })"
          />
        </div>
      </div>
    </div>

    <p v-if="absent !== ''" class="shrink-0 px-4 py-1 text-center text-sm text-muted">{{ absent }}</p>
    <div v-if="said.length > 0" class="mx-auto flex w-full max-w-2xl shrink-0 flex-col gap-2 px-4 py-2" data-talk-lines>
      <div v-for="line in said" :key="line.key" class="min-w-0" :class="props.look === 'tiles' ? 'text-center' : ''">
        <span v-if="props.look !== 'tiles' || line.saying" class="block text-sm text-muted">{{ line.name }}</span>
        <!-- Words still being said keep their end in sight, a kept line its start. -->
        <p v-if="line.saying" class="flex max-h-[2lh] flex-col justify-end overflow-hidden text-lg break-words"><span class="shrink-0">{{ line.words }}</span></p>
        <p v-else class="line-clamp-2 text-lg break-words"><span v-if="props.look === 'tiles'" class="me-2 text-sm text-muted">{{ line.name }}</span>{{ line.words }}</p>
      </div>
    </div>

    <footer
      class="flex shrink-0 items-center justify-center gap-4"
      :class="strip ? 'py-2' : 'pt-2 pb-[calc(var(--bmo-safe-bottom)+1rem)]'"
    >
      <UTooltip v-if="own !== undefined" :text="muteWords">
        <UButton
          class="rounded-full"
          :size="strip ? 'md' : 'xl'"
          :icon="own.muted ? 'i-material-symbols-mic-off' : 'i-material-symbols-mic'"
          :color="own.muted ? 'error' : 'neutral'"
          variant="soft"
          :aria-label="muteWords"
          :aria-pressed="own.muted"
          @click="emit('change', own.seat, { muted: !own.muted })"
        />
      </UTooltip>
      <UTooltip v-if="own !== undefined" :text="deafenWords">
        <UButton
          class="rounded-full"
          :size="strip ? 'md' : 'xl'"
          :icon="own.deafened ? 'i-material-symbols-headset-off' : 'i-material-symbols-headphones'"
          :color="own.deafened ? 'error' : 'neutral'"
          variant="soft"
          :aria-label="deafenWords"
          :aria-pressed="own.deafened === true"
          @click="emit('deafen', !own.deafened)"
        />
      </UTooltip>
      <TalkAudioDevices :size="strip ? 'md' : 'xl'" :disabled="own === undefined" @change="emit('reopen')" />
      <UDropdownMenu v-if="props.invitable" :items="inviteItems">
        <UTooltip :text="$t('room.action.talk_invite')">
          <UButton class="rounded-full" :size="strip ? 'md' : 'xl'" icon="i-material-symbols-person-add-outline" color="neutral" variant="soft" :aria-label="$t('room.action.talk_invite')" />
        </UTooltip>
      </UDropdownMenu>
      <UTooltip :text="$t('room.action.talk_leave')">
        <UButton class="rounded-full" :size="strip ? 'md' : 'xl'" icon="i-material-symbols-close" color="error" :aria-label="$t('room.action.talk_leave')" @click="emit('leave')" />
      </UTooltip>
    </footer>

    <ImageViewer v-if="photo !== null" v-model:open="viewing" :src="photo.src" :title="$t('room.label.avatar_of', { name: photo.name })" />
  </div>
</template>

<script setup lang="ts">
import { useIsland } from "bmo-ui/app/domain/island";

import { FORWARDNESS_WORDS, isSupervisor, seatFace, seatNote, shownSeats, TALK_LOOKS } from "~/domain/group-talk-view";
import { agentRowName } from "~/domain/agents";
import { AS_SENT } from "~/domain/talk-hearing";

import { countText } from "~/domain/numbers";

import { LIVE_FORWARDNESS } from "#shared/axes";

import type { DropdownMenuItem } from "@nuxt/ui";
import type { AvatarIndex } from "~/domain/avatars";
import type { GroupTalkState, SeatChange } from "~/domain/group-talk-room";
import type { TalkLine, TalkLook } from "~/domain/group-talk-view";
import type { Hearing } from "~/domain/talk-hearing";
import type { LiveForwardness, SupervisorSettingsView } from "#shared/axes";
import type { GroupSeat } from "#shared/live-talk";

const props = defineProps<{
  title: string;
  state: GroupTalkState;
  look: TalkLook;
  avatars: AvatarIndex;
  // Each account's number its photo is kept under.
  faces: ReadonlyMap<number, number>;
  lines: readonly TalkLine[];
  // Whether the talk is invited into from this screen.
  invitable: boolean;
  // The participation link made from this screen, or null.
  link: string | null;
  shrinkable: boolean;
}>();
const emit = defineEmits<{
  look: [look: TalkLook];
  shrink: [];
  leave: [];
  change: [seat: number, change: SeatChange];
  hear: [seat: number, hearing: Partial<Hearing>];
  deafen: [on: boolean];
  reopen: [];
  invite: [];
  copyLink: [];
  closeLink: [];
}>();
const { t } = useI18n();
const island = useIsland(t);

const strip = computed(() => props.look === "strip");
const seats = computed(() => shownSeats(props.state.talk?.seats ?? []));
const sitting = computed(() => seats.value.filter((seat) => !seat.out).length);
const own = computed(() => seats.value.find((seat) => seat.seat === props.state.seat));
const speaking = computed(() => props.state.speaking);
// People and supervisors stand in two rows in the look that parts them.
const groups = computed(() =>
  props.look === "rows"
    ? [seats.value.filter((seat) => !isSupervisor(seat)), seats.value.filter(isSupervisor)]
    : [seats.value]
);
// Everyone now speaking has a line, kept lines filling what room is left; the strip stands over the room, which shows
// the kept ones itself.
const said = computed(() => {
  const saying = props.lines.filter((line) => line.saying);

  if (strip.value) return saying;

  const room = (props.look === "tiles" ? 1 : 3) - saying.length;

  return [...(room > 0 ? props.lines.filter((line) => !line.saying).slice(-room) : []), ...saying];
});

const standing = computed(() => {
  if (props.state.stage === "joining") return t("room.status.talk_joining");

  return props.state.stage === "reconnecting" || props.state.uneven ? t("room.status.talk_reconnecting") : "";
});

const absent = computed(() =>
  (props.state.talk?.absent ?? [])
    .map(({ agent, reason }) => t(reason === "live-off" ? "room.label.talk_absent_off" : "room.label.talk_absent_voiceless", { name: agentRowName(agent) }))
    .join(" · ")
);

const muteWords = computed(() => t(own.value?.muted ? "room.action.talk_unmute" : "room.action.talk_mute"));

const deafenWords = computed(() => t(own.value?.deafened ? "room.action.talk_undeafen" : "room.action.talk_deafen"));
const hearingOf = (seat: GroupSeat): Hearing => props.state.hearing.get(seat.seat) ?? AS_SENT;

// The photo opened whole from a seat's menu.
const photo = ref<{ src: string; name: string } | null>(null);
const viewing = ref(false);

function view(src: string, name: string): void {
  photo.value = { src, name };
  viewing.value = true;
}

// A right click with a menu open brings no browser menu, inside it or beside it. Noted as the button goes down,
// since that press already shuts the menu.
let menuStood = false;
const menuStands = (): boolean => document.querySelector('[role="menu"]') !== null;
const noteMenu = (): void => void (menuStood = menuStands());

function keepBrowserMenuShut(event: MouseEvent): void {
  if (menuStood || menuStands()) event.preventDefault();

  menuStood = false;
}

onMounted(() => {
  document.addEventListener("pointerdown", noteMenu, true);
  document.addEventListener("contextmenu", keepBrowserMenuShut);
});
onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", noteMenu, true);
  document.removeEventListener("contextmenu", keepBrowserMenuShut);
});

const LOOK_WORDS: Record<TalkLook, string> = {
  tiles: "room.label.talk_look_tiles",
  rows: "room.label.talk_look_rows",
  strip: "room.label.talk_look_strip"
};

const lookItems = computed<DropdownMenuItem[]>(() =>
  TALK_LOOKS.map((look) => ({ label: t(LOOK_WORDS[look]), type: "checkbox", checked: props.look === look, onSelect: () => emit("look", look) }))
);

const inviteItems = computed<DropdownMenuItem[]>(() => [
  { label: t("room.action.talk_invite"), icon: "i-material-symbols-send-outline", onSelect: () => emit("invite") },
  ...(props.link === null
    ? []
    : [
        { label: t("room.action.talk_link_copy"), icon: "i-material-symbols-content-copy-outline", onSelect: () => emit("copyLink") },
        { label: t("room.action.talk_link_close"), icon: "i-material-symbols-link-off", color: "error" as const, onSelect: () => emit("closeLink") }
      ])
]);

// Each own supervisor's participation level, read as its menu opens.
const levels = ref<Record<string, LiveForwardness>>({});
const settingsOf = (agent: string): string => `/api/supervisors/${encodeURIComponent(agent)}/settings`;
const ownSupervisor = (seat: GroupSeat): string | null => (seat.mine && seat.server === undefined ? (seat.agentName ?? null) : null);

async function readLevel(seat: GroupSeat): Promise<void> {
  const agent = ownSupervisor(seat);

  if (agent === null) return;

  try {
    const view = await $fetch<SupervisorSettingsView>(settingsOf(agent));

    levels.value = { ...levels.value, [agent]: view.liveForwardness };
  } catch (error) {
    void island.fail(error, t("room.error.talk_level_read"));
  }
}

async function setLevel(agent: string, level: LiveForwardness): Promise<void> {
  try {
    await $fetch(settingsOf(agent), { method: "PATCH", body: { liveForwardness: level } });
    levels.value = { ...levels.value, [agent]: level };
  } catch (error) {
    void island.fail(error, t("common.error.save_failed"));
  }
}

function seatItems(seat: GroupSeat): DropdownMenuItem[][] {
  if (seat.seat === props.state.seat) return ownItems(seat);

  const agent = ownSupervisor(seat);

  if (agent === null) return heardItems(seat);

  if (seat.out) {
    return [
      [{ type: "label", label: seat.name }],
      [{ label: t("room.action.talk_return"), icon: "i-material-symbols-person-add-outline", onSelect: () => emit("change", seat.seat, { removed: false }) }]
    ];
  }

  return [...heardItems(seat), ...supervisorItems(seat, agent)];
}

// One's own sound is not heard, so one's own menu has no volume.
function ownItems(seat: GroupSeat): DropdownMenuItem[][] {
  return [
    [{ type: "label", label: seat.name }],
    [
      {
        label: t(seat.muted ? "room.action.talk_unmute" : "room.action.talk_mute"),
        icon: seat.muted ? "i-material-symbols-mic" : "i-material-symbols-mic-off",
        onSelect: () => emit("change", seat.seat, { muted: !seat.muted })
      },
      {
        label: deafenWords.value,
        icon: seat.deafened ? "i-material-symbols-headphones" : "i-material-symbols-headset-off",
        onSelect: () => emit("deafen", !seat.deafened)
      },
      { label: t("room.action.talk_leave"), icon: "i-material-symbols-close", color: "error", onSelect: () => emit("leave") }
    ]
  ];
}

// What the reader may set for any other seat, which nobody else is told.
function heardItems(seat: GroupSeat): DropdownMenuItem[][] {
  const { src } = seatFace(props.avatars, props.faces, seat);

  return [
    [{ type: "label", slot: "volume" }],
    [
      {
        label: t("room.action.talk_mute_me"),
        type: "checkbox",
        checked: hearingOf(seat).muted,
        onUpdateChecked: (muted: boolean) => emit("hear", seat.seat, { muted })
      },
      ...(src ? [{ label: t("room.action.talk_photo"), icon: "i-material-symbols-zoom-in", onSelect: () => view(src, seat.name) }] : [])
    ]
  ];
}

// The reader's own supervisor is muted for everyone, taken out, and told how much to speak up.
function supervisorItems(seat: GroupSeat, agent: string): DropdownMenuItem[][] {
  return [
    [
      {
        label: t(seat.muted ? "room.action.talk_unmute" : "room.action.talk_mute"),
        icon: seat.muted ? "i-material-symbols-mic" : "i-material-symbols-mic-off",
        onSelect: () => emit("change", seat.seat, { muted: !seat.muted })
      },
      { label: t("room.action.talk_remove"), icon: "i-material-symbols-person-remove-outline", color: "error", onSelect: () => emit("change", seat.seat, { removed: true }) }
    ],
    [
      { type: "label", label: t("agents.label.live_forwardness") },
      ...LIVE_FORWARDNESS.map((level) => ({
        label: t(FORWARDNESS_WORDS[level]),
        type: "checkbox" as const,
        checked: levels.value[agent] === level,
        disabled: levels.value[agent] === undefined,
        onSelect: () => void setLevel(agent, level)
      }))
    ]
  ];
}
</script>
