<template>
  <!-- A plugin's introduction pictures (docs/web.md, 「App catalogue」): a row that scrolls sideways, each picture opening
       whole with the ones beside it; nothing where there are none. -->
  <div v-if="props.pictures.length > 0" class="flex min-w-0 gap-2 overflow-x-auto" data-catalogue-pictures>
    <button
      v-for="(picture, index) in props.pictures"
      :key="`${index}:${picture.sha256}`"
      type="button"
      class="h-40 shrink-0 cursor-zoom-in overflow-hidden rounded-lg bg-elevated/60 hover:opacity-90 active:opacity-80 focus-inset"
      :style="{ width: `${widthOf(picture)}px` }"
      :aria-label="placed(index)"
      @click="open(index)"
    >
      <img :src="address(picture)" :srcset="drawnSet(address(picture))" :sizes="`${widthOf(picture)}px`" alt="" loading="lazy" class="size-full object-contain" />
    </button>
    <ImageViewer
      v-if="shown !== null"
      v-model:open="showing"
      :src="address(shown)"
      :title="placed(at)"
      :can-previous="at > 0"
      :can-next="at < props.pictures.length - 1"
      @previous="at -= 1"
      @next="at += 1"
    />
  </div>
</template>

<script setup lang="ts">
import { appUrl } from "~/domain/urls";
import { drawnSet } from "#shared/drawn-pictures";

import type { CataloguePicture } from "#shared/app-catalogue";

// The row's height in pixels, the widest a picture stands in it, and its width where it states no size.
const HEIGHT = 160;
const WIDEST = 320;
const UNSIZED = 240;

const props = defineProps<{ pictures: CataloguePicture[]; pictureAt: (sha256: string) => string }>();
const { t } = useI18n();
const at = ref(0);
const showing = ref(false);
const shown = computed(() => props.pictures[at.value] ?? null);

const address = (picture: CataloguePicture) => appUrl(props.pictureAt(picture.sha256));
const placed = (index: number) => t("app_catalogue.label.picture_place", { place: index + 1, count: props.pictures.length });
const widthOf = ({ width, height }: CataloguePicture) => (width === null || height === null ? UNSIZED : Math.min(WIDEST, Math.round((HEIGHT * width) / height)));

function open(index: number): void {
  at.value = index;
  showing.value = true;
}
</script>
