import { join } from "node:path";

import ts from "typescript";

// The console's type check (docs/web.md, the static check): the generated configs are written first, then every
// project the app's tsconfig refers to is checked in a process of its own, three lines of them side by side.

const APP = join(import.meta.dir, "..");

/** The projects long enough to take a line each; every other one shares the last line. */
const OWN_LINE = ["./.nuxt/tsconfig.app.json", "../../tests"];

export interface Outcome {
  passed: boolean;
  output: string;
}

export function lines(projects: string[]): string[][] {
  const own = projects.filter((project) => OWN_LINE.includes(project)).map((project) => [project]);
  const shared = projects.filter((project) => !OWN_LINE.includes(project));

  return [...own, shared];
}

/** Checks every project, the lines side by side, whatever fails; true where all of them passed. */
export async function checkProjects(
  projects: string[],
  check: (project: string) => Promise<Outcome>,
  report: (project: string, outcome: Outcome) => void
): Promise<boolean> {
  const passed = await Promise.all(
    lines(projects).map(async (line) => {
      let all = true;

      for (const project of line) {
        const outcome = await check(project);
        report(project, outcome);
        all &&= outcome.passed;
      }

      return all;
    })
  );

  return passed.every(Boolean);
}

function referred(): string[] {
  const { config, error } = ts.readConfigFile(join(APP, "tsconfig.json"), ts.sys.readFile);

  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));

  return (config.references as { path: string }[]).map((reference) => reference.path);
}

async function vueTsc(project: string): Promise<Outcome> {
  const child = Bun.spawn([join(APP, "node_modules/.bin/vue-tsc"), "--noEmit", "-p", project], { cwd: APP, stdout: "pipe", stderr: "pipe" });
  const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);

  return { passed: code === 0, output: out + err };
}

if (import.meta.main) {
  const prepare = Bun.spawn([join(APP, "node_modules/.bin/nuxi"), "prepare"], { cwd: APP, stdout: "inherit", stderr: "inherit" });

  if ((await prepare.exited) !== 0) process.exit(1);

  const passed = await checkProjects(referred(), vueTsc, (project, { passed, output }) => {
    process.stdout.write(`${passed ? "passed" : "failed"}: ${project}\n${output}`);
  });

  if (!passed) process.exitCode = 1;
}
