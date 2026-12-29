import { expect, test } from "bun:test";
import { defineComponent, h, inject, onBeforeUnmount, onMounted, onScopeDispose, provide, readonly, ref, shallowRef, toValue, useTemplateRef, watchEffect } from "vue";

import { globalsRestoredAfter } from "../../support/globals";
import { load, mounted, press, settled, useDocument } from "../component-mount";

const stoodIn = {
  inject,
  onBeforeUnmount,
  onMounted,
  onScopeDispose,
  provide,
  readonly,
  shallowRef,
  toValue,
  watchEffect,
  useRouter: () => ({ options: {}, beforeEach: () => undefined }),
  useState: (_key: string, make: () => unknown) => ref(make())
};

globalsRestoredAfter(Object.keys(stoodIn));
useDocument();

const UTextarea = defineComponent({
  inheritAttrs: false,
  setup: (_, { attrs, expose }) => {
    const textareaRef = useTemplateRef<HTMLTextAreaElement>("box");

    expose({ textareaRef });

    return () => h("textarea", { ...attrs, ref: "box" });
  }
});
const UTooltip = defineComponent({ inheritAttrs: false, setup: (_, { slots }) => () => slots.default?.() });

test("the box of a new quote opens holding the cursor", async () => {
  Object.assign(globalThis, stoodIn);
  Object.defineProperty(window, "visualViewport", { value: null, configurable: true });

  const feed = document.createElement("div");
  feed.innerHTML = '<div data-message="m1"><div data-words>some words here</div></div>';
  const RoomQuoting = await load("RoomQuoting");
  const root = ref<HTMLElement | null>(null);
  const items = [{ key: "m1", messageId: "1", senderName: "tester", text: "some words here", look: { side: "left" }, imageUrl: null }];

  mounted(() => h(RoomQuoting, { root: root.value, items, quotes: [] } as never), { UTextarea, UTooltip });
  document.body.append(feed);
  root.value = feed;
  await settled();

  const range = document.createRange();
  range.selectNodeContents(feed.querySelector("[data-words]")!);
  getSelection()!.removeAllRanges();
  getSelection()!.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
  await settled();
  await press(document.querySelector('[data-quote-menu] [aria-label="room.action.quote"]'));

  const box = document.querySelector("[data-quote-panel] textarea");

  expect(box).not.toBeNull();
  expect(document.activeElement === box).toBe(true);
});
