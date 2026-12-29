// The console's production builds in the harness's store (build-store.ts), keyed by what a build is made of.

import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

import { listed, sourceHash, type Kind, type Source } from "./build-store";

export const CONSOLES: Kind = { folder: "consoles", payload: "output", kept: 10 };

// The client but its tests, and the server's packs, which the console's configuration reads.
const SOURCES = ["client", "server/lang", ":(exclude)client/tests"];

// Read by the build and tracked by nothing.
const ENVIRONMENT = "client/apps/web/.env";

const DEPENDENCIES = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "overrides", "resolutions"] as const;

type Manifest = Partial<Record<(typeof DEPENDENCIES)[number], Record<string, unknown>>>;

/** The base path the console's configuration builds under. */
export function consoleBase(): string {
  return process.env.BMO_WEB_BASE_URL || "/bmo/";
}

/**
 * The key of the console as the working tree of `repository` would build it under `base`, or null where a package of
 * it is taken by a path outside the client, whose content the key would miss.
 */
export function consoleKey(repository: string, base = consoleBase()): string | null {
  const client = join(repository, "client");
  const hash = sourceHash();
  const files = listed(repository, SOURCES);

  hash.text("base", base);

  for (const file of files) {
    if (basename(file) === "package.json" && takesOutside(client, join(repository, file))) return null;

    hash.file(file, join(repository, file));
  }

  if (existsSync(join(repository, ENVIRONMENT))) hash.file(ENVIRONMENT, join(repository, ENVIRONMENT));

  return hash.digest();
}

export function consoleSource(repository: string): Source {
  return { repository, paths: SOURCES, key: () => consoleKey(repository) };
}

function takesOutside(client: string, file: string): boolean {
  if (!existsSync(file)) return false;

  const manifest = JSON.parse(readFileSync(file, "utf8")) as Manifest;

  return DEPENDENCIES.flatMap((group) => Object.values(manifest[group] ?? {})).some((version) => {
    const path = typeof version === "string" ? /^(?:file|link):(.*)$/.exec(version)?.[1] : undefined;

    if (path === undefined) return false;

    const within = relative(client, resolve(dirname(file), path));

    return within.startsWith("..") || isAbsolute(within);
  });
}
