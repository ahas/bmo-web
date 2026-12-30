import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { parse } from "vue/compiler-sfc";

// A screen that draws a panel or a close control of its own gives it to the back gesture (docs/web.md,
// 「Floating things」). What the component library floats registers itself.

const APP = join(import.meta.dir, "..", "apps", "web", "app");
const FLOATING = /^(UModal|UDrawer|USlideover|UPopover|FloatingWindow|\w*Dialog)$/;
const REGISTERS = /\b(useBackClose|useDocumentBack)\(/;
const CLOSES = /\baction\.close(_\w+)?\b/;

// The files that owe no registration of their own, each for a reason.
const OWES_NOTHING: Record<string, string> = {
  "components/TodoPanel.vue": "stands as a column of the page; what opens from it floats and registers itself",
  "components/PipelineCanvas.vue": "its palette stands as long as the canvas is edited",
  "components/ArtifactPanel.vue": "the side panel registers the document it shows",
  "components/QuestionAsk.vue": "drawn in the questions window, a floating one",
  "components/QuestionNotice.vue": "drawn in the questions window, a floating one",
  "components/DbRowDialog.vue": "drawn inside the dialog that opens it",
  "components/AgentLogDialog.vue": "drawn inside the dialog that opens it",
  "components/DesktopWindowControls.vue": "closes the desktop window itself",
  "pages/start.vue": "leaves the start guide for another page"
};

interface Node {
  tag?: string;
  children?: unknown;
  branches?: Node[];
}

function tags(node: Node): string[] {
  const under = [...(Array.isArray(node.children) ? (node.children as Node[]) : []), ...(node.branches ?? [])];

  return [...(node.tag === undefined ? [] : [node.tag]), ...under.flatMap(tags)];
}

/** Whether a component draws something to close that nothing gives to the back gesture. */
function unregistered(source: string): boolean {
  const { descriptor } = parse(source);
  const drawn = descriptor.template?.ast === undefined ? [] : tags(descriptor.template.ast);
  const aside = drawn.includes("aside");

  if (!aside && !CLOSES.test(source)) return false;
  if (REGISTERS.test(descriptor.scriptSetup?.content ?? "")) return false;

  return aside || !drawn.some((tag) => FLOATING.test(tag));
}

describe("a panel a screen draws and the back gesture", () => {
  test("a side panel or a close control is registered, or says why it owes none", async () => {
    const found: string[] = [];

    for await (const file of new Bun.Glob("**/*.vue").scan(APP)) {
      if (unregistered(await Bun.file(join(APP, file)).text())) found.push(file);
    }

    expect(found.sort()).toEqual(Object.keys(OWES_NOTHING).sort());
  });

  test("a new panel that registers nothing is found", () => {
    const panel = (script: string) => `<template><aside v-if="open">x</aside></template><script setup lang="ts">${script}</script>`;

    expect(unregistered(panel("const open = ref(false);"))).toBe(true);
    expect(unregistered(panel("const open = ref(false); useBackClose(open);"))).toBe(false);
  });
});
