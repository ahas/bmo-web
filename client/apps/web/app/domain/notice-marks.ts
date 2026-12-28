import { keysOf, noticeScreen } from "./notice-reads";

// Which notices the reader has marked important (docs/web.md, 「The side panel」), under the keys the read marks use.
// The marks are kept against the account on the server under the screen key `notice-marks`, a lent panel's under
// `notice-marks-<name>`.

/** The keys marked out of what the server kept; anything of another shape is none. */
export function readMarks(state: unknown): string[] {
  return keysOf((state as { important?: unknown } | null)?.important);
}

/** The marks with one key put on or taken off. */
export function withMark(marks: readonly string[], key: string, on: boolean): string[] {
  const others = marks.filter((one) => one !== key);

  return on ? [...others, key] : others;
}

/** The rows with the marked ones first, each half in the order it came. */
export function markedFirst<T>(rows: readonly T[], marked: (row: T) => boolean): T[] {
  return [...rows].sort((one, other) => Number(marked(other)) - Number(marked(one)));
}

let queue: Promise<void> = Promise.resolve();
const reading = new Set<string>();

/** The keys marked important, read once for the page. A change shows at once and goes back where the server refuses
 * it. Nothing is changed before the kept marks have been read, so a read that failed never writes over them. `name`
 * keeps a lent panel's marks apart, as its reads are. */
export function useNoticeMarks(name?: () => string) {
  const kept = useState<Record<string, string[]>>("notice-marks", () => ({}));
  const screen = (): string => noticeScreen("notice-marks", name?.());
  const marks = computed(() => kept.value[screen()] ?? []);
  const settled = computed(() => kept.value[screen()] !== undefined);

  function keep(at: string, keys: string[]): void {
    kept.value = { ...kept.value, [at]: keys };
  }

  async function load(at: string): Promise<void> {
    if (kept.value[at] !== undefined || reading.has(at)) return;

    reading.add(at);

    try {
      keep(at, readMarks((await $fetch<{ state: unknown }>(`/api/tab-states/${at}`)).state));
    } catch {
      // The next place that mounts asks again.
    }

    reading.delete(at);
  }

  onMounted(() => {
    watch(screen, (at) => void load(at), { immediate: true });
  });

  /** Marks or unmarks a key, keeping of the marks those of the notices `listed` alone, so a notice that has left the
   * list leaves the store too. Throws the server's refusal, with the key put back. */
  function toggle(key: string, listed: readonly string[]): Promise<void> {
    const at = screen();

    if (kept.value[at] === undefined) return Promise.resolve();

    const on = !kept.value[at].includes(key);

    keep(at, withMark(kept.value[at].filter((one) => listed.includes(one)), key, on));

    const done = queue.then(async () => {
      try {
        await $fetch(`/api/tab-states/${at}`, { method: "PUT", body: { state: { important: kept.value[at] } } });
      } catch (error) {
        keep(at, withMark(kept.value[at] ?? [], key, !on));
        throw error;
      }
    });

    queue = done.catch(() => undefined);

    return done;
  }

  return { marks, settled, toggle };
}
