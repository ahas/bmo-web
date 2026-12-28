import { waitEnded } from "./held-items";

import type { HeldItem, OwnerCheck } from "#shared/types";

// Which notices the reader has marked read (docs/web.md, 「The side panel」): a notice is a system notice, named by its
// own key, or a question, a check or a held item that waits on a decision alone, named `q:<id>`, `c:<id>` or `h:<id>`.
// The keys read are kept against the account
// on the server under the screen key `notice-reads`, so every place and every device shows the same count; a lent
// panel keeps its own under `notice-reads-<name>`.

/** The screen key a kind of notice mark is kept under, the console's own or a lent panel's. */
export function noticeScreen(kind: "notice-reads" | "notice-marks", name: string | undefined): string {
  return name === undefined ? kind : `${kind}-${name}`;
}

/** The keys of the notices the count takes now: every system notice, every open question, every check and the held
 * items whose waits have all ended. */
export function noticeKeys(
  system: readonly { key: string }[],
  questions: readonly { id: number }[],
  checks: readonly OwnerCheck[],
  held: readonly HeldItem[]
): string[] {
  return [
    ...system.map((notice) => notice.key),
    ...questions.map((question) => `q:${question.id}`),
    ...checks.map((check) => `c:${check.id}`),
    ...held.filter(waitEnded).map((item) => `h:${item.id}`)
  ];
}

/** The keys read out of what the server kept; anything of another shape is none. */
export function readKeys(state: unknown): string[] {
  return keysOf((state as { read?: unknown } | null)?.read);
}

/** A kept list of notice keys, each once; anything of another shape is none. */
export function keysOf(kept: unknown): string[] {
  if (!Array.isArray(kept)) return [];

  return [...new Set(kept.filter((key): key is string => typeof key === "string" && key !== ""))];
}

/** How many of the keys the reader has not marked read. */
export function unreadCount(keys: readonly string[], read: readonly string[]): number {
  const seen = new Set(read);

  return keys.filter((key) => !seen.has(key)).length;
}

let queue: Promise<void> = Promise.resolve();
const reading = new Set<string>();

/** The keys marked read as every place reads them: read once for the page and changed only by "read all". The change
 * shows at once and goes back where the server refuses it; a read that fails is none read. `name` keeps a lent panel's
 * reads apart from every other's, and is read again as it changes. */
export function useNoticeReads(name?: () => string) {
  const kept = useState<Record<string, string[]>>("notice-reads", () => ({}));
  const screen = (): string => noticeScreen("notice-reads", name?.());
  const read = computed(() => kept.value[screen()] ?? []);
  const settled = computed(() => kept.value[screen()] !== undefined);

  function keep(at: string, keys: string[]): void {
    kept.value = { ...kept.value, [at]: keys };
  }

  async function load(at: string): Promise<void> {
    if (kept.value[at] !== undefined || reading.has(at)) return;

    reading.add(at);

    try {
      keep(at, readKeys((await $fetch<{ state: unknown }>(`/api/tab-states/${at}`)).state));
    } catch {
      keep(at, []);
    }

    reading.delete(at);
  }

  onMounted(() => {
    watch(screen, (at) => void load(at), { immediate: true });
  });

  /** Keeps exactly these keys as read, in place of what was kept, so a notice that has left the list leaves the store
   * too. Throws the server's refusal, with the state put back. */
  function readAll(keys: readonly string[]): Promise<void> {
    const at = screen();
    const done = queue.then(async () => {
      const before = kept.value[at] ?? [];

      keep(at, [...keys]);

      try {
        await $fetch(`/api/tab-states/${at}`, { method: "PUT", body: { state: { read: [...keys] } } });
      } catch (error) {
        keep(at, before);
        throw error;
      }
    });

    queue = done.catch(() => undefined);

    return done;
  }

  return { read, settled, readAll };
}
