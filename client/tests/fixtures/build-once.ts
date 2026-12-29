// A process asking the build store for one key, for harness-build-store.test.ts: its build names itself in `builds`
// and lasts until `go` stands.

import { appendFileSync, existsSync, writeFileSync } from "node:fs";

import { builtOnce } from "../support/build-store";

const [store = "", repository = "", place = "", builds = "", go = ""] = process.argv.slice(2);

const placed = await builtOnce(
  store,
  { folder: "things", payload: "thing", kept: 3 },
  { repository, paths: ["."], key: () => "one-key" },
  place,
  async () => {
    appendFileSync(builds, `${process.pid}\n`);
    console.log("building");

    const deadline = Date.now() + 20_000;

    while (!existsSync(go)) {
      if (Date.now() > deadline) throw new Error("never told to go");
      await Bun.sleep(10);
    }

    writeFileSync(`${place}.output`, "built");

    return `${place}.output`;
  },
  20
);

console.log(placed.fromStore ? "taken" : "built");
