<template>
  <!-- An item's own mark, in a box of its own so a row and a details head read alike whether the item brought an icon
       or not (docs/web.md, 「App catalogue」). Its SVG is shown as a picture, so nothing of it runs on the page; one
       whose own colours would be lost on a background is the shape of a mask instead, in the text's colour. -->
  <span
    :class="['flex shrink-0 items-center justify-center overflow-hidden bg-elevated/60', props.large ? 'size-16 rounded-lg' : 'size-8 rounded-md']"
  >
    <span
      v-if="svg !== null && buried"
      :class="['bg-current text-muted', props.large ? 'size-16' : 'size-8']"
      :style="{ mask: `url(&quot;${source}&quot;) center / contain no-repeat` }"
      aria-hidden="true"
    />
    <img v-else-if="svg !== null" :src="source" alt="" :class="['object-contain', props.large ? 'size-16' : 'size-8']" />
    <template v-else>
      <!-- Hidden rather than left out until it arrives, so it loads while the kind's icon stands. -->
      <img
        v-if="raster !== null"
        v-show="loaded === raster"
        :src="appUrl(raster)"
        :srcset="drawnSet(appUrl(raster))"
        :sizes="props.large ? '64px' : '32px'"
        alt=""
        :class="['object-contain', props.large ? 'size-16' : 'size-8']"
        @load="loaded = raster"
        @error="broken = raster"
      />
      <UIcon v-if="raster === null || loaded !== raster" :name="name" :class="['text-muted', props.large ? 'size-9' : 'size-5']" :aria-label="label" role="img" />
    </template>
  </span>
</template>

<script setup lang="ts">
import { itemIcon } from "~/domain/app-catalogue";
import { svgText } from "~/domain/catalogue-svg";
import { appUrl } from "~/domain/urls";
import { drawnSet } from "#shared/drawn-pictures";
import { isBuried, svgColours } from "#shared/icon-paint";

import type { MarkedItem } from "~/domain/app-catalogue";

// Large, it heads an item's details as the marketplace's page does; small, it marks a row. `pictureAt` gives the
// address of a picture the item names by its hash; with none, such an item wears its kind's icon.
const props = defineProps<{ app: MarkedItem; label: string; large?: boolean; pictureAt?: (sha256: string) => string }>();

const mark = computed(() => itemIcon(props.app, props.pictureAt));
const name = computed(() => mark.value.name);
const fetched = ref<{ sha256: string; text: string } | null>(null);
const broken = ref<string | null>(null);
const loaded = ref<string | null>(null);
const vector = computed(() => (mark.value.picture?.type === "image/svg+xml" ? mark.value.picture : null));
const raster = computed(() => {
  const picture = mark.value.picture;

  return picture === null || picture.type === "image/svg+xml" || picture.address === broken.value ? null : picture.address;
});
const svg = computed(() => mark.value.svg ?? (fetched.value !== null && fetched.value.sha256 === vector.value?.sha256 ? fetched.value.text : null));
const buried = computed(() => {
  const colours = svg.value === null ? null : svgColours(svg.value);

  return colours !== null && isBuried(colours);
});
const source = computed(() =>
  svg.value === null ? "" : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.value)}`
);

// An SVG picture is read in the browser alone, the default icon standing until it arrives.
onMounted(() => {
  watch(
    () => vector.value?.sha256,
    async (sha256) => {
      const picture = vector.value;

      if (sha256 === undefined || picture === null) return;

      const text = await svgText(sha256, () => $fetch<string>(picture.address, { responseType: "text" }));

      if (text !== null && vector.value?.sha256 === sha256) fetched.value = { sha256, text };
    },
    { immediate: true }
  );
});
</script>
