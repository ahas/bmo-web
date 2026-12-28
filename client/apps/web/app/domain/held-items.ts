import { POLL_INTERVAL_MS } from "#shared/config";
import { useLiveRefresh } from "./events";
import { sameKept } from "./same-kept";

import type { HeldItem } from "#shared/types";

/** The held items, each with why it is held and what its hold waits for (docs/web.md, 「The side panel」), read once
 * for every place that shows or counts them: the whole board's, or one queue's. */
export interface HeldItems {
  held: ComputedRef<HeldItem[]>;
}

// Each list by its queue, the whole board's under no name, made on the first screen that asks and kept for the rest.
let state: Ref<Record<string, HeldItem[]>> | null = null;
const reading = new Map<string, Promise<void>>();

export function useHeldItems(queue?: () => string): HeldItems {
  const lists = (state ??= ref<Record<string, HeldItem[]>>({}));
  const of = (): string => queue?.() ?? "";

  if (import.meta.client) {
    watch(of, (at) => {
      if (lists.value[at] === undefined) void reload(at);
    }, { immediate: true });
  }

  // Each caller listens for itself, and the reading it asks for is shared, as the checks' is.
  useLiveRefresh(() => void reload(of()), { on: ["todo"], everyMs: POLL_INTERVAL_MS });

  return { held: computed(() => lists.value[of()] ?? []) };
}

/** Whether every moment an item's hold waits for has ended, so nothing it waits for is still to come: the item can go
 * on, or wants a new decision. A hold naming no moment never ends this way. */
export function waitEnded(item: HeldItem): boolean {
  return item.waits.length > 0 && item.waits.every((wait) => wait.outcome !== null);
}

function reload(queue: string): Promise<void> {
  const under = reading.get(queue) ?? read(queue).finally(() => reading.delete(queue));

  reading.set(queue, under);

  return under;
}

async function read(queue: string): Promise<void> {
  const lists = (state ??= ref<Record<string, HeldItem[]>>({}));

  try {
    const listed = await $fetch<HeldItem[]>("/api/todos/held", { query: queue === "" ? {} : { queue } });

    lists.value = { ...lists.value, [queue]: sameKept(lists.value[queue], listed) };
  } catch {
    // A read that failed says nothing: the next word from the bot asks again, and the screen keeps the last list.
  }
}
