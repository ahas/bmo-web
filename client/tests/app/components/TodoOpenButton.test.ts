import { describe, expect, test } from "bun:test";

// The count badge sits over the button that opens the panel; it lets a touch through to the button beneath.

const read = (name: string) => Bun.file(new URL(`../../../apps/web/app/components/${name}`, import.meta.url)).text();

describe("the notice count badge on a panel entrance", () => {
  test.each(["TodoOpenButton.vue", "SidePanel.vue"])("%s: the badge takes no touch", async (name) => {
    const source = await read(name);
    const chip = source.slice(source.indexOf("<UChip"), source.indexOf("<UButton", source.indexOf("<UChip")));

    expect(chip).toContain("pointer-events-none");
  });
});
