<template>
  <!-- One seat of a talk of several, the same parts in every look: the photo, the ring of one speaking, the marks of
       what is muted, the mark of one that cannot answer, the name, and the menu a press or a right click opens. -->
  <UDropdownMenu v-model:open="open" :items="props.items">
    <button
      type="button"
      class="flex min-w-0 flex-col items-center gap-1 text-center transition-colors select-none [-webkit-touch-callout:none] hover:bg-accented active:bg-accented/70"
      :class="[LOOK_CLASSES[props.look], props.look === 'tiles' && props.speaking ? 'ring-3 ring-success' : '']"
      :aria-label="$t(props.unable ? 'room.aria.talk_seat_menu_unable' : 'room.aria.talk_seat_menu', { name: props.name })"
      :aria-describedby="marks.length > 0 ? described : undefined"
      data-talk-seat
      :data-speaking="props.speaking || undefined"
      :data-muted="props.muted || undefined"
      :data-unable="props.unable || undefined"
      @contextmenu.prevent.stop="open = true"
    >
      <span class="relative flex shrink-0">
        <span v-if="props.speaking" class="absolute -inset-1.5 animate-pulse rounded-full ring-4 ring-success motion-reduce:animate-none" aria-hidden="true" />
        <ProfilePhoto
          :face="props.face"
          :name="props.name"
          :enlarge="false"
          :class="[FACE_CLASSES[props.look], props.muted || props.away ? 'opacity-50' : '']"
        />
        <span v-for="mark in marks" :key="mark.words" class="absolute -bottom-1 flex rounded-full p-1 text-inverted" :class="mark.class" role="img" :aria-label="mark.words">
          <UIcon :name="mark.icon" class="size-3.5" />
        </span>
        <span v-if="props.unable" class="absolute -end-1 -top-1 flex rounded-full bg-warning p-1 text-inverted" role="img" :aria-label="$t('room.label.talk_unable')">
          <UIcon name="i-material-symbols-voice-over-off" class="size-3.5" />
        </span>
      </span>
      <span class="mt-2 w-full truncate font-medium" :class="props.look === 'strip' ? 'text-sm' : ''">{{ props.name }}</span>
      <span v-if="props.look !== 'strip'" class="line-clamp-2 min-h-5 w-full text-sm break-keep text-muted">{{ props.note }}</span>
      <span v-if="marks.length > 0" :id="described" class="sr-only">{{ marks.map((mark) => mark.words).join(", ") }}</span>
    </button>

    <template #volume>
      <GroupSeatVolume :name="props.name" :volume="props.volume" @change="(volume) => emit('volume', volume)" />
    </template>
  </UDropdownMenu>
</template>

<script setup lang="ts">
import type { AvatarProps, DropdownMenuItem } from "@nuxt/ui";
import type { TalkLook } from "~/domain/group-talk-view";

const props = defineProps<{
  look: TalkLook;
  name: string;
  note: string;
  face: AvatarProps;
  speaking: boolean;
  muted: boolean;
  // The person hears nobody.
  deafened: boolean;
  // The reader alone does not hear this seat, or hears it this loud.
  unheard: boolean;
  volume: number;
  // A supervisor whose talk cannot answer now.
  unable: boolean;
  // Taken out of the talk.
  away: boolean;
  items: DropdownMenuItem[][];
}>();
const emit = defineEmits<{ menu: []; volume: [volume: number] }>();
const { t } = useI18n();
const described = useId();

const open = ref(false);
// Watched, since a right click opens it without the menu saying so.
watch(open, (stands) => stands && emit("menu"));

// Deafened says the microphone is off as well.
const marks = computed(() => [
  ...(props.unheard ? [{ icon: "i-material-symbols-volume-off", words: t("room.label.talk_unheard"), class: "-start-1 bg-inverted" }] : []),
  ...(props.deafened ? [{ icon: "i-material-symbols-headset-off", words: t("room.label.talk_deafened"), class: "-end-1 bg-error" }] : []),
  ...(props.muted && !props.deafened ? [{ icon: "i-material-symbols-mic-off", words: t("room.label.talk_muted"), class: "-end-1 bg-error" }] : [])
]);

const LOOK_CLASSES: Record<TalkLook, string> = {
  tiles: "w-full rounded-lg bg-elevated px-2 pt-4 pb-2 sm:pt-6 sm:pb-4",
  rows: "w-20 rounded-md px-1 py-2 sm:w-28",
  strip: "w-16 shrink-0 rounded-md px-1 py-2"
};

const FACE_CLASSES: Record<TalkLook, string> = {
  tiles: "size-16 text-2xl sm:size-24 sm:text-4xl",
  rows: "size-14 text-2xl sm:size-24 sm:text-4xl",
  strip: "size-11 text-lg sm:size-14 sm:text-xl"
};
</script>
