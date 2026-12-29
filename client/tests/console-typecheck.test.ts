import { expect, test } from "bun:test";
import { join } from "node:path";

import ts from "typescript";

import { sortReferences } from "../apps/web/modules/typecheck";
import { checkProjects, lines } from "../apps/web/scripts/typecheck";

// The console's type check is incremental and checks every project on what its files hold (docs/web.md, the static
// check). The generated projects are read as the check wrote them.

const APP = join(import.meta.dir, "../apps/web");
const config = ts.readConfigFile(join(APP, "tsconfig.json"), ts.sys.readFile).config;
const referred = (config.references as { path: string }[]).map((one) => one.path);

test("type references stand in one order, whatever order they were gathered in", () => {
  const gathered = [{ types: "b" }, { path: "c.d.ts" }, { types: "a" }];
  const otherwise = gathered.toReversed();

  sortReferences(gathered);
  sortReferences(otherwise);

  expect(gathered).toEqual([{ types: "a" }, { types: "b" }, { path: "c.d.ts" }]);
  expect(otherwise).toEqual(gathered);
});

test("every project the check reads is incremental, with build info of its own outside the build folder", () => {
  const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} };
  const options = referred.map((path) => {
    const config = join(APP, path);

    return ts.getParsedCommandLineOfConfigFile(config.endsWith(".json") ? config : join(config, "tsconfig.json"), {}, host)!.options;
  });
  const buildInfos = options.map((one) => ts.getTsBuildInfoEmitOutputFilePath(one)!);

  expect(options.map((one) => one.incremental)).toEqual(referred.map(() => true));
  expect(new Set(buildInfos).size).toBe(referred.length);
  expect(buildInfos.filter((file) => file.includes("/.nuxt/"))).toEqual([]);
});

test("every project the app refers to is checked exactly once, one nobody named among them", () => {
  const projects = [...referred, "./.nuxt/tsconfig.added.json"];

  expect(lines(projects).flat().toSorted()).toEqual(projects.toSorted());
});

test("one failing project fails the check, and every other one is still checked", async () => {
  const checked: string[] = [];
  const failing = lines(referred).at(-1)![0]!;
  const passed = await checkProjects(
    referred,
    async (project) => ({ passed: project !== failing, output: "" }),
    (project) => checked.push(project)
  );

  expect(passed).toBe(false);
  expect(checked.toSorted()).toEqual(referred.toSorted());
});
