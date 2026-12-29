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
    <UIcon v-else :name="name" :class="['text-muted', props.large ? 'size-9' : 'size-5']" :aria-label="label" role="img" />
  </span>
</template>

<script setup lang="ts">
import { itemIcon } from "~/domain/app-catalogue";
import { isBuried, svgColours } from "#shared/icon-paint";

import type { CatalogueApp } from "#shared/app-catalogue";

// Large, it heads an item's details as the marketplace's page does; small, it marks a row.
const props = defineProps<{ app: Pick<CatalogueApp, "kind" | "extension" | "listing">; label: string; large?: boolean }>();

const mark = computed(() => itemIcon(props.app));
const svg = computed(() => mark.value.svg);
const name = computed(() => mark.value.name);
const buried = computed(() => {
  const colours = svg.value === null ? null : svgColours(svg.value);

  return colours !== null && isBuried(colours);
});
const source = computed(() =>
  svg.value === null ? "" : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.value)}`
);
</script>
