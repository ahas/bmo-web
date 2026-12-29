// The builds a console stands on, kept under keys made from the source they were built of and shared by every
// checkout of the machine (docs/checks.md, 「The builds a console stands on」). Only Node's and Bun's own
// modules are used here, so a deployed release, which holds no packages, can keep its builds too.

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** One kind of build: the folder of the store it stands in, the name its payload takes there, how many are kept. */
export interface Kind {
  folder: string;
  payload: string;
  kept: number;
}

/** What a build is made of: the key of its source as it stands now, and where that source is. */
export interface Source {
  repository: string;
  paths: string[];
  /** Null where the source cannot be told apart by its content, so its builds are not kept. */
  key(): string | null;
}

/** What is written beside a build, as `built.json` in the store. */
export interface Built {
  key: string | null;
  commit: string;
  uncommitted: boolean;
  builtAt: string;
  builtIn: string;
  /** False where the build stands for this console alone: no key, or a source changed while it was built. */
  kept: boolean;
}

/** A build placed for a console, as written beside it in `<place>.built.json`. */
export interface Placed extends Built {
  fromStore: boolean;
}

const RECORD = "built.json";
const DAY_MS = 24 * 60 * 60 * 1000;
const UNUSED_MS = 7 * DAY_MS;
const SAY_EVERY_MS = 60_000;

export function buildStore(): string {
  return process.env.BMO_BUILD_STORE || join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "bmo-web");
}

/** A SHA-256 over named contents, each name and length stated so no two sets of them read alike. */
export function sourceHash() {
  const hash = createHash("sha256");
  const text = (label: string, content: string | Buffer): void => {
    hash.update(`${label}\0${Buffer.byteLength(content)}\0`).update(content);
  };

  return {
    text,
    // A label never holds the folder a checkout stands in, so every checkout makes the same key.
    file(label: string, file: string): void {
      let content: Buffer;

      try {
        content = readFileSync(file);
      } catch (error) {
        // Listed by git and deleted in the working tree.
        if (isMissing(error)) return;
        throw error;
      }

      text(label, content);
    },
    digest: (): string => hash.digest("hex")
  };
}

/** The files of `folder` git tracks or would add, by their names from it. */
export function listed(folder: string, paths: string[]): string[] {
  const names = git(folder, "ls-files", "-coz", "--exclude-standard", "--", ...paths).split("\0");

  return [...new Set(names.filter((name) => name !== ""))].sort();
}

export function git(folder: string, ...args: string[]): string {
  const ran = Bun.spawnSync(["git", "-C", folder, ...args], { stdout: "pipe", stderr: "pipe" });

  if (!ran.success) throw new Error(`git ${args[0]} failed in ${folder}: ${ran.stderr.toString()}`);

  return ran.stdout.toString();
}

/** Places the build kept under `key` at `place`, marking it used; null where none is kept. */
export function take(store: string, kind: Kind, key: string, place: string): Placed | null {
  const entry = join(store, kind.folder, key);
  const payload = join(entry, kind.payload);
  const record = join(entry, RECORD);

  clear(place);

  const before = statSync(record, { throwIfNoEntry: false });

  if (before === undefined) return null;

  used(payload);

  // Hard links, so a console's copy outlives the entry's pruning at no cost in disk.
  if (!copy("-al", payload, place) && !copy("-a", payload, place)) {
    clear(place);
    return null;
  }

  let built: Built;

  try {
    built = JSON.parse(readFileSync(record, "utf8")) as Built;
  } catch (error) {
    if (!isMissing(error)) throw error;
    clear(place);
    return null;
  }

  // An entry pruned or replaced while it was copied may have left the copy short.
  if (statSync(record, { throwIfNoEntry: false })?.ino !== before.ino) {
    clear(place);
    return null;
  }

  const placed = beside(place, { ...built, fromStore: true });

  prune(store, kind);

  return placed;
}

/** Keeps a copy of the build at `payload` under its record's key, unless one stands there already. */
export function put(store: string, kind: Kind, payload: string, record: Built & { key: string }): void {
  const folder = join(store, kind.folder);
  const entry = join(folder, record.key);
  const writing = join(folder, `.writing-${process.pid}`);

  if (existsSync(join(entry, RECORD))) {
    used(join(entry, kind.payload));
  } else {
    rmSync(writing, { recursive: true, force: true });
    mkdirSync(writing, { recursive: true });
    mustCopy(payload, join(writing, kind.payload));
    used(join(writing, kind.payload));
    writeFileSync(join(writing, RECORD), JSON.stringify(record));
    // What stands there without a record is no build.
    remove(folder, record.key);

    try {
      renameSync(writing, entry);
    } catch (error) {
      if (!["ENOTEMPTY", "EEXIST"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      rmSync(writing, { recursive: true, force: true });
    }
  }

  prune(store, kind);
}

/**
 * Builds with `build`, which answers where its output stands, places a copy at `place` and keeps one where the source
 * reads the same after the build as before it.
 */
export async function buildInto(store: string, kind: Kind, source: Source, place: string, build: () => Promise<string>): Promise<Placed> {
  const key = source.key();
  const state = {
    commit: git(source.repository, "rev-parse", "HEAD").trim(),
    uncommitted: git(source.repository, "status", "--porcelain", "--", ...source.paths) !== ""
  };
  const payload = await build();
  const record: Built = {
    key,
    ...state,
    builtAt: new Date().toISOString(),
    builtIn: source.repository,
    kept: key !== null && source.key() === key
  };

  if (record.kept) put(store, kind, payload, { ...record, key: key! });
  clear(place);
  mustCopy(payload, place);

  return beside(place, { ...record, fromStore: false });
}

/**
 * Places the kept build of the source at `place`, building it first where none is kept. Of the processes asking for
 * one key at once a single one builds, and the others take what it kept.
 */
export async function builtOnce(
  store: string,
  kind: Kind,
  source: Source,
  place: string,
  build: () => Promise<string>,
  sayEveryMs = SAY_EVERY_MS
): Promise<Placed> {
  const key = source.key();

  if (key === null) return buildInto(store, kind, source, place, build);

  const found = take(store, kind, key, place);

  if (found !== null) return found;

  const release = await lock(store, `${kind.folder}-${key}`, sayEveryMs);

  try {
    return take(store, kind, key, place) ?? (await buildInto(store, kind, source, place, build));
  } finally {
    await release();
  }
}

// The lock is a `flock` child's, which lets go once its input closes: on release, or when this process is gone.
async function lock(store: string, name: string, sayEveryMs: number): Promise<() => Promise<void>> {
  const folder = join(store, "locks");
  const file = join(folder, `${name}.lock`);

  mkdirSync(folder, { recursive: true });

  const holder = spawn("flock", [file, "sh", "-c", "echo held; exec cat >/dev/null"], { stdio: ["pipe", "pipe", "inherit"] });
  const gone = new Promise<number | null>((resolve, reject) => {
    holder.once("exit", resolve);
    holder.once("error", reject);
  });
  // A wait is said aloud, since the testbed ends a command silent for long as hung.
  const waiting = setInterval(() => console.error(`still waiting for another process's build (${name.slice(0, 24)})`), sayEveryMs);

  try {
    await Promise.race([
      new Promise((resolve) => holder.stdout.once("data", resolve)),
      gone.then((code) => {
        throw new Error(`flock ended before it held ${file} (exit ${code})`);
      })
    ]);
  } finally {
    clearInterval(waiting);
  }

  // `flock` leaves the time as it was, and a lock unused for long is pruned.
  utimesSync(file, new Date(), new Date());

  return async () => {
    holder.stdin.end();
    await gone;
  };
}

// Keeps the few of a kind used last and drops what was not used or finished for long.
function prune(store: string, kind: Kind): void {
  const folder = join(store, kind.folder);
  const now = Date.now();
  const age = (path: string): number => now - (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? now);
  const entries: { name: string; age: number }[] = [];

  for (const name of names(folder)) {
    if (name.startsWith(".")) {
      if (age(join(folder, name)) > DAY_MS) rmSync(join(folder, name), { recursive: true, force: true });
      continue;
    }

    const payload = join(folder, name, kind.payload);

    entries.push({ name, age: age(existsSync(payload) ? payload : join(folder, name)) });
  }

  entries.sort((a, b) => a.age - b.age);

  for (const [rank, entry] of entries.entries()) {
    if (rank >= kind.kept || entry.age > UNUSED_MS) remove(folder, entry.name);
  }

  const locks = join(store, "locks");

  // Removed only while held, so a lock somebody holds stays.
  for (const name of names(locks)) {
    const file = join(locks, name);

    if (age(file) > UNUSED_MS) spawnSync("flock", ["-n", file, "rm", "-f", file]);
  }
}

// Renamed away first, so a copy under way never succeeds on a half-removed entry.
function remove(folder: string, name: string): void {
  const removing = join(folder, `.removing-${process.pid}-${name}`);

  try {
    renameSync(join(folder, name), removing);
  } catch (error) {
    if (isMissing(error)) return;
    throw error;
  }

  rmSync(removing, { recursive: true, force: true });
}

function names(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

// The payload's own time is when it was last used.
function used(payload: string): void {
  try {
    utimesSync(payload, new Date(), new Date());
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

function copy(how: "-a" | "-al", from: string, to: string): boolean {
  clear(to);
  mkdirSync(dirname(to), { recursive: true });

  return spawnSync("cp", [how, from, to], { stdio: "ignore" }).status === 0;
}

function mustCopy(from: string, to: string): void {
  if (!copy("-a", from, to)) throw new Error(`${from} could not be copied to ${to}`);
}

function clear(place: string): void {
  rmSync(place, { recursive: true, force: true });
  rmSync(`${place}.built.json`, { force: true });
}

function beside(place: string, placed: Placed): Placed {
  writeFileSync(`${place}.built.json`, JSON.stringify(placed));

  return placed;
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}
