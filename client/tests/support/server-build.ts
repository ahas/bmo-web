// The account server's builds in the harness's store (build-store.ts), keyed by the server's source, so checkouts
// whose server source is the same build it once.

import { readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

import { git, listed, sourceHash, type Kind, type Source } from "./build-store";

/** The binary's name, as the server crate names it. */
export const SERVER = "bmo-web-server";

/** Few are kept, each being large. */
export const SERVERS: Kind = { folder: "servers", payload: SERVER, kept: 6 };

// What of the repository the binary is built from; `relations.toml` is compiled into it.
const SOURCES = ["server", "Cargo.toml", "Cargo.lock", "relations.toml", ":(exclude)server/tests", ":(exclude)server/client/tests"];

interface Manifest {
  workspace?: { dependencies?: Record<string, string | { path?: string }> };
}

/**
 * The key of the server's source as the working tree of `repository` holds it, with the crates the workspace takes by
 * a path outside it and the root manifest of each such crate's repository.
 */
export function serverKey(repository: string): string {
  const hash = sourceHash();

  for (const file of listed(repository, SOURCES)) hash.file(file, join(repository, file));

  const manifest = Bun.TOML.parse(readFileSync(join(repository, "Cargo.toml"), "utf8")) as Manifest;

  for (const [name, dependency] of Object.entries(manifest.workspace?.dependencies ?? {})) {
    if (typeof dependency === "string" || dependency.path === undefined) continue;

    const folder = resolve(repository, dependency.path);
    const within = relative(repository, folder);

    if (!within.startsWith("..") && !isAbsolute(within)) continue;

    for (const file of listed(folder, ["."])) hash.file(`${name}/${file}`, join(folder, file));
    hash.file(`${name}:workspace`, join(git(folder, "rev-parse", "--show-toplevel").trim(), "Cargo.toml"));
  }

  return hash.digest();
}

export function serverSource(repository: string): Source {
  return { repository, paths: SOURCES, key: () => serverKey(repository) };
}
