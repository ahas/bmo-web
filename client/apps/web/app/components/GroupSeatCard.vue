<template>
  <!-- One seat of a talk of several, the same parts in every look: the photo, the ring of one speaking, the muted
       mark, the name and, on the reader's own supervisor, its menu. -->
  <component
    :is="props.items === null ? 'div' : UDropdownMenu"
    v-bind="props.items === null ? {} : { items: props.items }"
    @update:open="(open: boolean) => open && emit('menu')"
  >
    <component
      :is="props.items === null ? 'div' : 'button'"
      :type="props.items === null ? undefined : 'button'"
      class="flex min-w-0 flex-col items-center gap-1 text-center"
      :class="[
        LOOK_CLASSES[props.look],
        props.items === null ? '' : 'transition-colors hover:bg-accented active:bg-accented/70',
        props.look === 'tiles' && props.speaking ? 'ring-3 ring-success' : ''
      ]"
      :aria-label="props.items === null ? undefined : $t('room.aria.talk_seat_menu', { name: props.name })"
      data-talk-seat
      :data-speaking="props.speaking || undefined"
      :data-muted="props.muted || undefined"
    >
      <span class="relative flex shrink-0">
        <span v-if="props.speaking" class="absolute -inset-1.5 animate-pulse rounded-full ring-4 ring-success motion-reduce:animate-none" aria-hidden="true" />
        <ProfilePhoto
          :face="props.face"
          :name="props.name"
          :enlarge="props.items === null"
          :class="[FACE_CLASSES[props.look], props.muted || props.away ? 'opacity-50' : '']"
        />
        <span v-if="props.muted" class="absolute -end-1 -bottom-1 flex rounded-full bg-error p-1 text-inverted" role="img" :aria-label="$t('room.label.talk_muted')">
          <UIcon name="i-material-symbols-mic-off" class="size-3.5" />
        </span>
      </span>
      <span class="mt-2 w-full truncate font-medium" :class="props.look === 'strip' ? 'text-sm' : ''">{{ props.name }}</span>
      <span v-if="props.look !== 'strip'" class="line-clamp-2 min-h-5 w-full text-sm break-keep text-muted">{{ props.note }}</span>
    </component>
  </component>
</template>

<script setup lang="ts">
import { UDropdownMenu } from "#components";

import type { AvatarProps, DropdownMenuItem } from "@nuxt/ui";
import type { TalkLook } from "~/domain/group-talk-view";

const props = defineProps<{
  look: TalkLook;
  name: string;
  note: string;
  face: AvatarProps;
  speaking: boolean;
  muted: boolean;
  // Taken out of the talk.
  away: boolean;
  items: DropdownMenuItem[][] | null;
}>();
const emit = defineEmits<{ menu: [] }>();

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
