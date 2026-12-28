import { ref } from "vue";

import { outboxOf, withSent, withWaiting } from "../../apps/web/app/domain/outbox";
import { outboxStore } from "../../apps/web/app/domain/outbox-store";

// A failure the store would report fails the test instead.
function rethrown(_doing: "save" | "load", error: unknown): void {
  throw error;
}

// What the outbox store's browser test drives in its page: the store, with the room screen's own way of holding lines.
const kept = { ref, outboxStore, outboxOf, withSent, withWaiting, rethrown };

declare global {
  interface Window {
    kept: typeof kept;
  }
}

Object.assign(globalThis, { kept });
