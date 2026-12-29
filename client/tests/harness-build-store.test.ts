import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { buildInto, builtOnce, put, take, type Kind } from "./support/build-store";
import { consoleKey } from "./support/client-build";
import { serverKey } from "./support/server-build";

// The harness's store of builds (docs/checks.md, 「The account model on a scratch console」): a console must never stand
// on a build of another source than its checkout's, one source is built once, and the store does not fill the disk.

const scratch = mkdtempSync(join(tmpdir(), "bmo-web-build-store-"));
const children: Bun.Subprocess[] = [];

afterAll(() => {
  for (const child of children) child.kill("SIGKILL");
  rmSync(scratch, { recursive: true, force: true });
});

const KIND: Kind = { folder: "things", payload: "thing", kept: 3 };
const DAY = 24 * 60 * 60;

function write(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function aged(path: string, secondsAgo: number): void {
  const at = new Date(Date.now() - secondsAgo * 1000);

  utimesSync(path, at, at);
}

function git(folder: string, ...args: string[]): void {
  expect(Bun.spawnSync(["git", "-C", folder, "-c", "user.name=tester", "-c", "user.email=tester@example.test", ...args]).success).toBe(true);
}

function committed(folder: string): void {
  git(folder, "init", "--quiet");
  git(folder, "add", ".");
  git(folder, "commit", "--quiet", "-m", "start");
}

function changes(key: () => string | null): () => boolean {
  let last = key();

  return () => {
    const before = last;

    last = key();

    return last !== before;
  };
}

function record(key: string) {
  return { key, commit: "abc", uncommitted: false, builtAt: new Date().toISOString(), builtIn: scratch, kept: true };
}

describe("the keys of the kept builds", () => {
  test("the server's follows its source, in the checkout and in a crate taken from outside it", () => {
    const repository = join(scratch, "web");
    const outside = join(scratch, "sdk");

    write(join(repository, "Cargo.toml"), '[workspace.dependencies]\nserde = "1"\nroad = { path = "../sdk/crates/road" }\n');
    write(join(repository, "server/src/main.rs"), "one");
    write(join(outside, "Cargo.toml"), "[workspace]\n");
    write(join(outside, "crates/road/src/lib.rs"), "one");
    committed(repository);
    committed(outside);

    const changed = changes(() => serverKey(repository));

    write(join(repository, "server/tests/main.rs"), "a test");
    expect(changed()).toBe(false);
    write(join(repository, "server/src/main.rs"), "two");
    expect(changed()).toBe(true);
    write(join(repository, "server/src/new.rs"), "untracked");
    expect(changed()).toBe(true);
    write(join(outside, "crates/road/src/lib.rs"), "two");
    expect(changed()).toBe(true);
    write(join(outside, "Cargo.toml"), "[workspace]\nresolver = \"3\"\n");
    expect(changed()).toBe(true);
    rmSync(join(repository, "server/src/main.rs"));
    expect(changed()).toBe(true);
  });

  test("the console's follows what a build is made of, and there is none where a package is taken from outside", () => {
    const repository = join(scratch, "console");
    const manifest = join(repository, "client/apps/web/package.json");

    write(join(repository, ".gitignore"), ".env\n");
    write(manifest, '{ "dependencies": { "kit": "file:../../vendor/kit.tgz" } }');
    write(join(repository, "client/apps/web/app/page.vue"), "one");
    write(join(repository, "server/lang/ko.yaml"), "one");
    committed(repository);

    const changed = changes(() => consoleKey(repository, "/bmo/"));

    write(join(repository, "client/tests/page.test.ts"), "a test");
    expect(changed()).toBe(false);
    write(join(repository, "client/apps/web/app/page.vue"), "two");
    expect(changed()).toBe(true);
    write(join(repository, "client/apps/web/app/new.vue"), "untracked");
    expect(changed()).toBe(true);
    write(join(repository, "server/lang/ko.yaml"), "two");
    expect(changed()).toBe(true);
    write(join(repository, "client/apps/web/.env"), "NAME=1");
    expect(changed()).toBe(true);
    expect(consoleKey(repository, "/other/")).not.toBe(consoleKey(repository, "/bmo/"));

    for (const version of ["file:../../../shared/kit", "link:../../../shared/kit"]) {
      write(manifest, JSON.stringify({ devDependencies: { kit: version } }));
      expect(consoleKey(repository, "/bmo/")).toBeNull();
    }
  });
});

describe("the kept builds", () => {
  const source = join(scratch, "source");

  write(join(source, "main"), "one");
  committed(source);

  const built = join(scratch, "built-thing");
  const keep = (store: string, key: string): void => {
    write(built, key);
    put(store, KIND, built, record(key));
  };
  const payload = (store: string, key: string): string => join(store, KIND.folder, key, KIND.payload);
  const held = (store: string): string[] => readdirSync(join(store, KIND.folder)).sort();

  test("only the few used last stay, taking one counts as using it, and an old build's own time does not count", () => {
    const store = join(scratch, "few");
    const place = join(scratch, "few-taken");

    expect(take(store, KIND, "first", place)).toBeNull();
    for (const key of ["first", "second", "third"]) keep(store, key);
    aged(payload(store, "first"), 300);
    aged(payload(store, "second"), 200);
    aged(payload(store, "third"), 100);
    expect(take(store, KIND, "first", place)).toMatchObject({ key: "first", commit: "abc", fromStore: true });
    expect(readFileSync(place, "utf8")).toBe("first");
    expect(JSON.parse(readFileSync(`${place}.built.json`, "utf8"))).toMatchObject({ key: "first", fromStore: true });

    write(built, "fourth");
    aged(built, 30 * DAY);
    put(store, KIND, built, record("fourth"));
    expect(held(store)).toEqual(["first", "fourth", "third"]);
    expect(readFileSync(place, "utf8")).toBe("first");
  });

  test("what was not used for a week, and what was left unfinished or locked long ago, is removed", () => {
    const store = join(scratch, "stale");

    keep(store, "unused");
    aged(payload(store, "unused"), 8 * DAY);
    write(join(store, KIND.folder, ".writing-1", "thing"), "half");
    aged(join(store, KIND.folder, ".writing-1"), 2 * DAY);
    write(join(store, "locks", "things-old.lock"), "");
    aged(join(store, "locks", "things-old.lock"), 8 * DAY);
    keep(store, "new");

    expect(held(store)).toEqual(["new"]);
    expect(readdirSync(join(store, "locks"))).toEqual([]);
  });

  test("a folder holding no record is no build, and a build put under its key replaces it", () => {
    const store = join(scratch, "unrecorded");
    const place = join(scratch, "unrecorded-taken");

    write(payload(store, "key"), "of who knows what");
    expect(take(store, KIND, "key", place)).toBeNull();
    expect(existsSync(place)).toBe(false);
    keep(store, "key");
    expect(take(store, KIND, "key", place)).not.toBeNull();
    expect(readFileSync(place, "utf8")).toBe("key");
  });

  test("a build whose source changed while it was made stands for this console alone", async () => {
    const store = join(scratch, "moved");
    const place = join(scratch, "moved-taken");
    let key = "before";
    const placed = await buildInto(store, KIND, { repository: source, paths: ["."], key: () => key }, place, async () => {
      key = "after";
      write(built, "of neither");

      return built;
    });

    expect(placed).toMatchObject({ key: "before", kept: false, uncommitted: false, fromStore: false });
    expect(readFileSync(place, "utf8")).toBe("of neither");
    expect(take(store, KIND, "before", place)).toBeNull();
  });

  test("a source with no key is built every time", async () => {
    const store = join(scratch, "keyless");
    const place = join(scratch, "keyless-taken");
    let builds = 0;
    const build = async (): Promise<string> => {
      builds += 1;
      write(built, "keyless");

      return built;
    };

    for (let asked = 0; asked < 2; asked += 1) {
      await builtOnce(store, KIND, { repository: source, paths: ["."], key: () => null }, place, build);
    }

    expect(builds).toBe(2);
    expect(existsSync(store)).toBe(false);
  });
});

describe("processes asking for one build at once", () => {
  const repository = join(scratch, "asked");

  write(join(repository, "main"), "one");
  committed(repository);

  function asking(name: string) {
    const folder = join(scratch, name);
    const builds = join(folder, "builds");
    const go = join(folder, "go");

    mkdirSync(folder, { recursive: true });

    return {
      go: () => writeFileSync(go, ""),
      builds: () => readFileSync(builds, "utf8").trim().split("\n").length,
      start: (who: string) => {
        const script = new URL("fixtures/build-once.ts", import.meta.url).pathname;
        const args = [join(folder, "store"), repository, join(folder, who), builds, go];
        const child = Bun.spawn(["bun", script, ...args], { stdout: "pipe", stderr: "pipe" });

        children.push(child);

        return { child, out: heard(child.stdout), err: heard(child.stderr) };
      }
    };
  }

  // Reads a stream until it has said `words`, failing where it ends without them.
  function heard(stream: ReadableStream<Uint8Array>): (words: string) => Promise<void> {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let said = "";

    return async (words) => {
      while (!said.includes(words)) {
        const { done, value } = await reader.read();

        if (done) throw new Error(`the process ended without saying "${words}": ${said}`);
        said += decoder.decode(value, { stream: true });
      }
    };
  }

  test("one builds while the others wait, and they take what it kept", async () => {
    const asked = asking("shared");
    const first = asked.start("first");

    await first.out("building");

    const second = asked.start("second");

    await second.err("still waiting");
    asked.go();
    await first.out("built");
    await second.out("taken");
    expect([await first.child.exited, await second.child.exited]).toEqual([0, 0]);
    expect(asked.builds()).toBe(1);
  });

  test("where the one building dies, the next takes over", async () => {
    const asked = asking("orphaned");
    const first = asked.start("first");

    await first.out("building");

    const second = asked.start("second");

    await second.err("still waiting");
    first.child.kill("SIGKILL");
    await second.out("building");
    asked.go();
    await second.out("built");
    expect(await second.child.exited).toBe(0);
    expect(asked.builds()).toBe(2);
  });
});
