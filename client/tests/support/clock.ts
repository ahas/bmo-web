// A clock the test turns: what waits on it runs only when fired.
export function clock() {
  const waiting = new Set<() => void>();

  return {
    waiting,
    later: (run: () => void) => {
      waiting.add(run);

      return () => void waiting.delete(run);
    },
    fire: () => {
      for (const run of [...waiting]) {
        waiting.delete(run);
        run();
      }
    }
  };
}

export async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
}
