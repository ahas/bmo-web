<!-- A colour picked from the console's eight, each a swatch named on hover; null, where offered, is no colour. -->
<template>
  <div role="radiogroup" :aria-label="props.label" class="flex flex-wrap gap-2">
    <button
      v-for="one in props.choices"
      :key="one ?? 'none'"
      type="button"
      role="radio"
      :aria-checked="colour === one"
      :aria-label="colourName(one)"
      :data-tooltip="colourName(one)"
      class="flex size-8 items-center justify-center rounded-full hover:bg-elevated active:bg-accented focus-inset"
      :class="colour === one ? 'ring-2 ring-primary' : ''"
      @click="colour = one"
    >
      <UIcon v-if="one === null" name="i-material-symbols-block" class="size-5 text-muted" />
      <span v-else class="size-5 rounded-full" :class="FOLDER_SWATCHES[one]" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { FOLDER_COLOUR_NAMES, FOLDER_SWATCHES } from "~/domain/folder-colours";

import type { FolderColour } from "#shared/sidebar-layout";

const props = defineProps<{ choices: readonly (FolderColour | null)[]; label: string }>();

const colour = defineModel<FolderColour | null>({ required: true });

const { t } = useI18n();
const colourName = (one: FolderColour | null) => t(one === null ? "screens.label.folder_colour_none" : FOLDER_COLOUR_NAMES[one]);
</script>
