// The TODO board's whole reads, one at a time (docs/web.md, the TODO panel's section): news arriving faster than a
// read answers never leaves the list waiting on a newer one.

export interface BoardReads {
  // `question` names the list asked for; `work` reads it and puts it in, leaving off once `cut` says so. A question
  // already being read is read once more after it, with the latest `work`. Resolves once a read begun by this ask or
  // after it has ended, or has been cut.
  ask: (question: string, work: (cut: AbortSignal) => Promise<void>) => Promise<void>;
  // Stops the read under way and drops the one waiting: what they answer is of no use any more.
  cut: () => void;
  reading: () => boolean;
  // Moves with every read begun and every cut, so a narrower read can tell that a whole one came since.
  mark: () => number;
}

interface Turn {
  question: string;
  work: (cut: AbortSignal) => Promise<void>;
  stop: AbortController;
  done: Promise<void>;
  end: () => void;
}

function turn(question: string, work: Turn["work"]): Turn {
  let end = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });

  return { question, work, stop: new AbortController(), done, end };
}

export function boardReads(): BoardReads {
  let running: Turn | null = null;
  let waiting: Turn | null = null;
  let mark = 0;

  async function run(one: Turn): Promise<void> {
    running = one;
    mark += 1;

    try {
      await one.work(one.stop.signal);
    } finally {
      one.end();

      if (running === one) {
        const next = waiting;

        running = null;
        waiting = null;
        if (next !== null) void run(next);
      }
    }
  }

  function cut(): void {
    mark += 1;
    running?.stop.abort();
    running?.end();
    waiting?.end();
    running = null;
    waiting = null;
  }

  return {
    ask: (question, work) => {
      if (running?.question === question) {
        waiting ??= turn(question, work);
        waiting.work = work;

        return waiting.done;
      }

      cut();

      const one = turn(question, work);

      void run(one);

      return one.done;
    },
    cut,
    reading: () => running !== null,
    mark: () => mark
  };
}
