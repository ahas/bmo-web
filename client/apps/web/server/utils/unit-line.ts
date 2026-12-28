// The line a call waits in before it goes to a unit (docs/web.md, 「A call waits for its answer」). Bun's `fetch`
// keeps one set of slots for the whole process, so a unit that stops answering would take them all and hold up the
// calls to every other unit.

/** How many calls to one unit may be out with no answer begun. */
export const CALLS_AT_ONCE = 64;

/** How long a call not yet sent waits for its turn. */
export const TURN_WAIT_MS = 30_000;

/**
 * Makes `call` once `key` has a turn free, and frees the turn when `call` settles: for a `fetch`, when the answer
 * begins or fails. A call whose `signal` aborts, or whose turn does not come in time, is never made.
 */
export type UnitLine = <T>(key: string, signal: AbortSignal | null | undefined, call: () => Promise<T>) => Promise<T>;

interface Line {
  out: number;
  waiting: Set<() => void>;
}

export function unitLine(atOnce: number = CALLS_AT_ONCE, waitMs: number = TURN_WAIT_MS): UnitLine {
  const lines = new Map<string, Line>();

  function wait(line: Line, key: string, signal: AbortSignal | null | undefined): Promise<void> {
    return new Promise((resolve, reject) => {
      const leave = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", aborted);
        line.waiting.delete(go);
      };
      const go = (): void => {
        leave();
        resolve();
      };
      const aborted = (): void => {
        leave();
        reject(signal?.reason);
      };
      const timer = setTimeout(() => {
        leave();
        reject(new Error(`no turn for a call to ${key} within ${waitMs} ms`));
      }, waitMs);

      signal?.addEventListener("abort", aborted);
      line.waiting.add(go);
    });
  }

  return async (key, signal, call) => {
    signal?.throwIfAborted();

    const line = lines.get(key) ?? { out: 0, waiting: new Set<() => void>() };

    lines.set(key, line);

    if (line.out < atOnce) line.out += 1;
    else await wait(line, key, signal);

    try {
      return await call();
    } finally {
      // A turn passes straight to the one waiting longest, so the count out stands.
      const [next] = line.waiting;

      if (next !== undefined) next();
      else if (--line.out === 0) lines.delete(key);
    }
  };
}

/** The line every call the console makes on a unit stands in. */
export const inUnitLine: UnitLine = unitLine();
