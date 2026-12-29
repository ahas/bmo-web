// `bun client/tests/support/keep-release.ts`, run by a deployment in its release: keeps the console output and the
// server the release built in the store, under the keys a checkout of the same source asks for (docs/checks.md,
// 「The builds a console stands on」). It never builds, and does nothing where the machine keeps no store.

import { existsSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";

import { buildStore, git, put } from "./build-store";
import { CONSOLES, consoleSource } from "./client-build";
import { SERVER, SERVERS, serverSource } from "./server-build";

export function keepRelease(release: string, store = buildStore()): void {
  if (!existsSync(store)) return;

  // The crates taken by a path outside the repository are found from the release itself, not from a link to it.
  const repository = realpathSync(release);

  for (const [kind, source, built] of [
    [CONSOLES, consoleSource(repository), "client/apps/web/.output"],
    [SERVERS, serverSource(repository), `bin/${SERVER}`]
  ] as const) {
    try {
      const payload = join(repository, built);
      const builtAt = statSync(payload).mtime.toISOString();
      const key = source.key();

      if (key === null) continue;

      put(store, kind, payload, {
        key,
        commit: git(repository, "rev-parse", "HEAD").trim(),
        uncommitted: git(repository, "status", "--porcelain", "--", ...source.paths) !== "",
        builtAt,
        builtIn: repository,
        kept: true
      });
      console.log(`${kind.folder}: the release's build is kept under key ${key.slice(0, 12)}`);
    } catch (error) {
      console.log(`${kind.folder}: the release's build was not kept: ${(error as Error).message.split("\n")[0]}`);
    }
  }
}

if (import.meta.main) keepRelease(new URL("../../..", import.meta.url).pathname);
