// How a console gets one of its builds: out of the store at once where it is kept, and else from kept-build.ts in the
// testbed's turn (docs/checks.md, 「The builds a console stands on」).

import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { buildStore, take, type Kind, type Placed } from "./build-store";
import type { WatchedChildren } from "./children";
import { CONSOLES } from "./client-build";
import { SERVER, SERVERS } from "./server-build";

const CLIENT = new URL("../..", import.meta.url).pathname;

// How often a run still waiting for its turn is overtaken by a build another checkout kept meanwhile.
const LOOK_EVERY_MS = 2000;

interface Wanted {
  kind: Kind;
  name: string;
  adapter: string[];
}

const WANTED = {
  console: { kind: CONSOLES, name: "output", adapter: ["--adapter", "node"] },
  server: { kind: SERVERS, name: SERVER, adapter: [] }
} satisfies Record<string, Wanted>;

export interface Asked {
  what: keyof typeof WANTED;
  /** Where the build is placed and the run's log written. */
  folder: string;
  /** The key of the source as it stands, null where its builds are not kept. */
  key: string | null;
  env?: Record<string, string>;
}

export interface Ready {
  path: string;
  placed: Placed;
}

/** The testbed's turn is asked for before the store's lock is taken, so a holder of either never waits for the other. */
export async function keptOrBuilt(children: WatchedChildren, asked: Asked, lookEveryMs = LOOK_EVERY_MS): Promise<Ready> {
  const { kind, name, adapter } = WANTED[asked.what];
  const { key } = asked;
  const store = buildStore();
  const place = join(asked.folder, name);
  const found = key === null ? null : take(store, kind, key, place);

  if (found !== null) return { path: place, placed: found };

  // Written by the run once its turn has come, from where on the store is its own to read.
  const started = `${place}.started`;

  rmSync(started, { force: true });

  const overtaken = new AbortController();
  let ended = false;
  const run = children.complete(
    {
      command: "bmo-testbed",
      args: ["run", ...adapter, "--", "bun", "tests/support/kept-build.ts", asked.what, place],
      cwd: CLIENT,
      env: { ...asked.env, BMO_BUILD_STORE: store },
      name: `${asked.what} build`,
      log: join(asked.folder, `${asked.what}-build.log`)
    },
    overtaken.signal
  );
  const over = run.then(
    () => void (ended = true),
    () => void (ended = true)
  );

  while (key !== null && !ended && !existsSync(started)) {
    // A path of its own, so looking never clears what the run is placing.
    const taken = take(store, kind, key, `${place}.taken`);

    if (taken !== null) {
      overtaken.abort();
      await over;

      return { path: `${place}.taken`, placed: taken };
    }

    await Promise.race([over, Bun.sleep(lookEveryMs)]);
  }

  await run;

  return { path: place, placed: JSON.parse(readFileSync(`${place}.built.json`, "utf8")) as Placed };
}

/** The line a console's run keeps of the build it stands on. */
export function buildLine(what: keyof typeof WANTED, placed: Placed, head: string): string {
  const from = placed.fromStore ? "from the store" : placed.kept ? "built now" : "built now for this console alone";
  const key = placed.key === null ? "no key" : `key ${placed.key.slice(0, 12)}`;
  const changes = placed.uncommitted ? "with uncommitted changes" : "no uncommitted changes";

  return `${what}: ${from}, ${key}, built at ${placed.builtAt} of commit ${placed.commit.slice(0, 12)}, ${changes}; this checkout is at ${head.slice(0, 12)}`;
}
