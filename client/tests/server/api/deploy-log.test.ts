import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { asked, routeOf } from "../../support/nitro";
import { scratchDir } from "../../support/scratch";
import { globalsRestoredAfter } from "../../support/globals";

import type { DeployLogLine } from "../../../apps/web/shared/types";

// The deployment log the popover reads (docs/web.md, 「Deployment in the title bar」): the journal of the named unit's
// deploy unit, for the administrator alone.

const scratch = scratchDir("bmo-web-deploy-log-");
const root = join(scratch, "unit-a");
const before = process.env.DEPLOY_ROOTS_UNDER;

mkdirSync(root);
writeFileSync(join(root, "deploy-progress.json"), JSON.stringify({ unit: "deploy-unit-a", pid: 42, startedAt: 1_000, stages: [] }));
process.env.DEPLOY_ROOTS_UNDER = scratch;

afterAll(() => {
  if (before === undefined) delete process.env.DEPLOY_ROOTS_UNDER;
  else process.env.DEPLOY_ROOTS_UNDER = before;
  rmSync(scratch, { recursive: true, force: true });
});

const read = await routeOf<DeployLogLine[]>(import("../../../apps/web/server/api/deploy/log.get"));

globalsRestoredAfter(["requireAdministrator"]);

describe("the deployment log", () => {
  test("reads the named unit's journal by its record's deploy unit, and starts nothing for a name no root bears", async () => {
    // The route reads the exit code and the output alone of what the process answers.
    const journal = { exitCode: 0, stdout: Buffer.from(JSON.stringify({ MESSAGE: "built", __REALTIME_TIMESTAMP: "2000000" })) } as ReturnType<typeof Bun.spawnSync>;
    const spawned = spyOn(Bun, "spawnSync").mockReturnValue(journal);

    try {
      expect((await asked(read, { query: { unit: "deploy-unit-a" } })).answer).toEqual([]);
      expect(spawned).not.toHaveBeenCalled();
      expect((await asked(read, { query: { unit: "unit-a" } })).answer).toEqual([{ at: 2_000, text: "built" }]);
      expect(spawned.mock.calls[0]![0]).toContain("deploy-unit-a");
    } finally {
      spawned.mockRestore();
    }
  });

  test("is refused to anyone but the administrator", async () => {
    (globalThis as Record<string, unknown>).requireAdministrator = async () => {
      throw Object.assign(new Error("not allowed"), { statusCode: 403 });
    };

    expect((await asked(read, { query: { unit: "unit-a" } })).status).toBe(403);
  });
});
