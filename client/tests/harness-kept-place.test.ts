import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { put } from "./support/build-store";
import { WatchedChildren } from "./support/children";
import { keptOrBuilt } from "./support/kept-place";
import { SERVERS } from "./support/server-build";

// A console asking for a build that is not kept yet, with a stand-in for the testbed: one still waiting for its turn
// is overtaken by a build kept meanwhile, and one whose turn has come is left to place its own.

const scratch = mkdtempSync(join(tmpdir(), "bmo-web-kept-place-"));
const storeBefore = process.env.BMO_BUILD_STORE;
let watched: WatchedChildren | null = null;

afterEach(async () => {
  await watched?.stop(200);
  watched = null;
});

afterAll(() => {
  if (storeBefore === undefined) delete process.env.BMO_BUILD_STORE;
  else process.env.BMO_BUILD_STORE = storeBefore;

  rmSync(scratch, { recursive: true, force: true });
});

// A console's folder, its store, and a `bmo-testbed` that runs `script` with the build's place in `$place`.
function ask(name: string, script: string) {
  const folder = join(scratch, name);
  const bin = join(folder, "bin");

  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "bmo-testbed"), `#!/bin/sh\nfor place; do :; done\n${script}\n`);
  chmodSync(join(bin, "bmo-testbed"), 0o755);
  process.env.BMO_BUILD_STORE = join(folder, "store");
  watched = new WatchedChildren(() => {});

  const ready = keptOrBuilt(watched, { what: "server", folder, key: "a-key", env: { PATH: `${bin}:${process.env.PATH}` } }, 20);

  return { folder, ready };
}

function keep(folder: string): void {
  const payload = join(folder, "payload");

  writeFileSync(payload, "kept by another");
  put(join(folder, "store"), SERVERS, payload, { key: "a-key", commit: "c", uncommitted: false, builtAt: "then", builtIn: folder, kept: true });
}

describe("a build a console asks for", () => {
  test("kept by another while the run waits, is taken and the run ended", async () => {
    const { folder, ready } = ask("waiting", "exec sleep 30");

    keep(folder);

    const { path, placed } = await ready;

    expect(readFileSync(path, "utf8")).toBe("kept by another");
    expect(placed.fromStore).toBe(true);
  });

  test("is left to a run whose turn has come", async () => {
    const { folder, ready } = ask(
      "started",
      `: > "$place.started"
until [ -e "$place.go" ]; do sleep 0.02; done
printf own > "$place"
printf '{"fromStore":false}' > "$place.built.json"`
    );
    const place = join(folder, "bmo-web-server");

    // Bounded by the test's own limit.
    while (!existsSync(`${place}.started`)) await Bun.sleep(10);
    keep(folder);
    writeFileSync(`${place}.go`, "");

    const { path, placed } = await ready;

    expect(readFileSync(path, "utf8")).toBe("own");
    expect(placed.fromStore).toBe(false);
  });
});
