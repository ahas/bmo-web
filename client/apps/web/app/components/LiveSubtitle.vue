<template>
  <!-- A window of a few lines on words of a live talk (docs/web.md, 「Live talk」). The whole text stands in the
       document for a screen reader; the window only shows the part of it that is said. -->
  <span ref="window" class="block overflow-hidden break-words" :style="{ maxHeight: `${props.lines}lh` }">
    <span
      ref="text"
      class="block"
      :class="slides ? 'transition-transform duration-(--bmo-motion-unfold) ease-(--bmo-ease-move) motion-reduce:transition-none' : ''"
      :style="{ transform: `translateY(-${top}lh)` }"
    >{{ props.text }}</span>
  </span>
</template>

<script setup lang="ts">
import { nextLine, spokenFill } from "~/domain/live-subtitles";

import type { ShownLine, SpokenSound } from "~/domain/live-subtitles";

// `sound` is where the words' sound has come to; words with none are being received, and show their end.
const props = withDefaults(defineProps<{ text: string; sound?: SpokenSound; lines?: number }>(), { sound: undefined, lines: 3 });

// How often a sounding line's place is read.
const LOOK_MS = 100;

const frame = useTemplateRef<HTMLElement>("window");
const body = useTemplateRef<HTMLElement>("text");
// The first line of the text the window shows.
const top = ref(0);
const slides = ref(false);
let shown: ShownLine | null = null;

const fill = computed(() => (props.sound === undefined ? null : spokenFill(props.text, props.sound.pace)));

// The line of the text the character at `offset` stands on; a space folded away stands with what is before it.
function lineOf(node: Text, offset: number, height: number): number {
  const range = document.createRange();
  const rectAt = (at: number): DOMRect | undefined => {
    range.setStart(node, at);
    range.setEnd(node, at + 1);

    return range.getClientRects()[0];
  };
  const first = rectAt(0);

  for (let at = Math.min(offset, node.length - 1); at > 0 && first !== undefined; at--) {
    const rect = rectAt(at);

    if (rect !== undefined) return Math.round((rect.top - first.top) / height);
  }

  return 0;
}

function look(): void {
  const element = body.value;
  const node = element?.firstChild;

  if (!element || !(node instanceof Text) || node.length === 0) return;

  const height = parseFloat(getComputedStyle(element).lineHeight);
  const total = Math.round(element.offsetHeight / height);
  // Nothing is measured of a window not drawn.
  if (!(total > 0)) return;

  const spoken = props.sound === undefined || fill.value === null ? null : lineOf(node, fill.value(props.sound.place()), height);

  shown = nextLine(shown, spoken, total - 1, performance.now());
  // The line said stands in the window's middle.
  top.value = Math.max(0, Math.min(shown.line - Math.floor((props.lines - 1) / 2), total - props.lines));
}

// Lines wrapped anew, at first and at another width, are stood at rather than slid to.
async function stand(): Promise<void> {
  slides.value = false;
  shown = null;
  look();
  await nextTick();
  // Laid out once where it stands, so that turning the slide on moves nothing.
  void body.value?.offsetHeight;
  slides.value = true;
}

onMounted(() => {
  let width = 0;
  const resized = new ResizeObserver(([entry]) => {
    if (entry!.contentRect.width === width) return;

    width = entry!.contentRect.width;
    void stand();
  });
  const looking = setInterval(() => {
    if (props.sound !== undefined) look();
  }, LOOK_MS);

  resized.observe(frame.value!);
  onBeforeUnmount(() => {
    resized.disconnect();
    clearInterval(looking);
  });
});

watch(() => props.text, look, { flush: "post" });
// A line shown at its end before its sound was told of is stood at again where that sound is.
watch(() => props.sound === undefined, stand, { flush: "post" });
</script>
