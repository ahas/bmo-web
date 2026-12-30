import { useBackClose } from "bmo-ui/app/domain/layers";
import { computed, nextTick, onScopeDispose, ref, watch } from "vue";

import { closeSideDocument, documentAsked, documentPlace, sideDocument } from "./side-documents";

import type { Ref } from "vue";

/** Closes the place's document to the back gesture while this copy of the panel shows it (docs/web.md, 「The side
 * panel」); `reloads` counts the presses that loaded the document anew. */
export function useDocumentBack(visible: Ref<boolean>, place: "aside" | "drawer", reloads: Ref<number>): void {
  const stands = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  watch(
    visible,
    (now) => {
      clearTimeout(timer);

      if (!now || place === "aside") stands.value = now;
      // The drawer's own layer is found on the page once it is drawn, and the document's has to stand over it.
      else void nextTick(() => (timer = setTimeout(() => (stands.value = visible.value), 0)));
    },
    { immediate: true }
  );
  onScopeDispose(() => clearTimeout(timer));

  useBackClose(stands, closeSideDocument, {
    beside: "side-document",
    asked: documentAsked,
    renew: computed(() => `${documentPlace.value} ${sideDocument.value?.href} ${reloads.value}`)
  });
}
