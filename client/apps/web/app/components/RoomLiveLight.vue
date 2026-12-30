<template>
  <canvas ref="canvas" class="h-64 min-h-10 w-full shrink text-(--chat-mine-voice)" aria-hidden="true" />
</template>

<script setup lang="ts">
import { useNarrow } from "bmo-ui/app/domain/screen";
import { BMO_MINT } from "#shared/bmo-controls";

import { drawLight } from "~/domain/live-light";
import { agentVoice, micVoice } from "~/domain/live-spectrum";

import type { Rgb } from "~/domain/live-light";
import type { TalkTaps } from "~/domain/live-talk-device";

const props = defineProps<{ taps: TalkTaps | null }>();

const MAX_RATIO = 1.5;
const canvas = useTemplateRef<HTMLCanvasElement>("canvas");
const colorMode = useColorMode();
const still = useNarrow("(prefers-reduced-motion: reduce)");
let glow: CanvasRenderingContext2D | null = null;
let dot: CanvasRenderingContext2D | null = null;
let mint: Rgb = [0, 0, 0];
let mine: { css: string; colour: Rgb } | null = null;
let frame: number | null = null;

// A canvas reads any CSS colour, the theme's own notations included.
function rgbOf(css: string): Rgb {
  if (dot === null) return [0, 0, 0];

  dot.clearRect(0, 0, 1, 1);
  dot.fillStyle = css;
  dot.fillRect(0, 0, 1, 1);

  const [red, green, blue] = dot.getImageData(0, 0, 1, 1).data;

  return [red!, green!, blue!];
}

// The person's voice and the agent's, each moving with its own sound, wherever the agent's is heard.
function draw(now: number): void {
  const element = canvas.value;
  const painted = element?.getContext("2d");

  if (element && painted && glow) {
    const css = getComputedStyle(element).color;

    if (mine?.css !== css) mine = { css, colour: rgbOf(css) };

    // Nothing is read for a light that stands still.
    const taps = still.value ? null : props.taps;

    drawLight(painted, glow, {
      width: element.clientWidth,
      height: element.clientHeight,
      ratio: Math.min(MAX_RATIO, window.devicePixelRatio),
      dark: colorMode.value === "dark",
      time: still.value ? 0 : now / 1000,
      still: still.value,
      person: { heights: taps && micVoice(taps.mic), colour: mine.colour },
      agent: { heights: taps && agentVoice(taps.agent), colour: mint }
    });
  }

  frame = requestAnimationFrame(draw);
}

function stop(): void {
  if (frame !== null) cancelAnimationFrame(frame);

  frame = null;
}

// Drawn only while the view stands.
watch(canvas, (element) => {
  stop();
  if (element === null) return;

  glow ??= document.createElement("canvas").getContext("2d");
  dot ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  mint = rgbOf(BMO_MINT);
  frame = requestAnimationFrame(draw);
});

onBeforeUnmount(stop);
</script>
