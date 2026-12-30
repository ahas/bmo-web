import { expect, test } from "bun:test";
import { join } from "node:path";

import ts from "typescript";

import { sortReferences } from "../apps/web/modules/typecheck";
import { checkProjects, lines } from "../apps/web/scripts/typecheck";
import { scratchDir } from "./support/scratch";

// The console's type check is incremental and checks every project on what its files hold (docs/web.md, the static
// check). The test that reads the generated projects generates them itself.

const APP = join(import.meta.dir, "../apps/web");
const config = ts.readConfigFile(join(APP, "tsconfig.json"), ts.sys.readFile).config;
const referred = (config.references as { path: string }[]).map((one) => one.path);

// A host that reads `.nuxt` from a build made now, under the paths the check names.
async function preparedHost(): Promise<ts.ParseConfigFileHost> {
  // `nuxi prepare` empties its build folder, so the folder is one below the scratch directory's mark.
  const built = join(scratchDir("bmo-web-typecheck-"), "nuxt");
  const prepare = Bun.spawn(["bun", "--bun", "nuxi", "prepare"], {
    cwd: APP,
    env: { ...process.env, BMO_WEB_BUILD_DIR: built, NODE_ENV: "production" },
    stdout: "pipe",
    stderr: "pipe"
  });
  const [out, err, code] = await Promise.all([
    new Response(prepare.stdout).text(),
    new Response(prepare.stderr).text(),
    prepare.exited
  ]);

  if (code !== 0) throw new Error(`nuxi prepare exited ${code}\n${out}${err}`);

  const generated = join(APP, ".nuxt/");
  const actual = (path: string) => (path.startsWith(generated) ? join(built, path.slice(generated.length)) : path);

  return {
    ...ts.sys,
    fileExists: (path) => ts.sys.fileExists(actual(path)),
    readFile: (path) => ts.sys.readFile(actual(path)),
    onUnRecoverableConfigFileDiagnostic: () => {}
  };
}

test("type references stand in one order, whatever order they were gathered in", () => {
  const gathered = [{ types: "b" }, { path: "c.d.ts" }, { types: "a" }];
  const otherwise = gathered.toReversed();

  sortReferences(gathered);
  sortReferences(otherwise);

  expect(gathered).toEqual([{ types: "a" }, { types: "b" }, { path: "c.d.ts" }]);
  expect(otherwise).toEqual(gathered);
});

test("every project the check reads is incremental, with build info of its own outside the build folder", async () => {
  const host = await preparedHost();
  const options = referred.map((path) => {
    const config = join(APP, path);

    return ts.getParsedCommandLineOfConfigFile(config.endsWith(".json") ? config : join(config, "tsconfig.json"), {}, host)!.options;
  });
  const buildInfos = options.map((one) => ts.getTsBuildInfoEmitOutputFilePath(one)!);

  expect(options.map((one) => one.incremental)).toEqual(referred.map(() => true));
  expect(new Set(buildInfos).size).toBe(referred.length);
  expect(buildInfos.filter((file) => file.includes("/.nuxt/"))).toEqual([]);
}, 120_000);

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
