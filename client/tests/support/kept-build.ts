// `bun tests/support/kept-build.ts <console|server> <place>`: places the checkout's console output or account server
// at `place`, from the store where it is kept and else built and kept, with what it is of in `<place>.built.json`.

import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { buildStore, builtOnce, type Placed } from "./build-store";
import { consoleBase, CONSOLES, consoleSource } from "./client-build";
import { SERVER, SERVERS, serverSource } from "./server-build";

const REPOSITORY = new URL("../../..", import.meta.url).pathname;
const CLIENT = join(REPOSITORY, "client");
const APP = join(CLIENT, "apps", "web");

// The production build's own folders, so the change check's build and a development console keep theirs.
const OUTPUT = ".check-build/browser/output";

// One line of Cargo's JSON messages, as far as the built binary is read off it.
interface CargoMessage {
  reason?: string;
  target?: { name?: string };
  executable?: string | null;
}

/** Builds the checkout's account server through the testbed's Cargo verb and answers where the binary stands. */
async function buildServer(): Promise<string> {
  const build = Bun.spawn(
    ["bmo-testbed", "cargo", "build", "-p", SERVER, "--bin", SERVER, "--message-format=json-render-diagnostics"],
    { cwd: REPOSITORY, stdout: "pipe", stderr: "inherit" }
  );
  const said = await new Response(build.stdout).text();

  if ((await build.exited) !== 0) throw new Error(`the checkout's ${SERVER} did not build (exit ${build.exitCode})`);

  const built = said
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as CargoMessage)
    .find((message) => message.reason === "compiler-artifact" && message.target?.name === SERVER && message.executable);

  if (built?.executable == null) throw new Error(`the build named no ${SERVER} binary`);

  return built.executable;
}

async function ran(command: string[], cwd: string, env: Record<string, string> = {}): Promise<void> {
  const child = Bun.spawn(command, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "inherit", "inherit"] });

  if ((await child.exited) !== 0) throw new Error(`${command.join(" ")} failed in ${cwd} (exit ${child.exitCode})`);
}

async function buildConsole(): Promise<string> {
  await ran(["bun", "install", "--frozen-lockfile"], CLIENT);

  if (!existsSync(join(APP, ".nuxt", "tsconfig.app.json"))) {
    await ran(["bun", "--bun", "nuxi", "prepare"], APP, { BMO_WEB_BUILD_DIR: ".nuxt" });
  }

  await ran(["bun", "run", "build"], APP, {
    BMO_WEB_BASE_URL: consoleBase(),
    BMO_WEB_BUILD_DIR: ".check-build/browser/nuxt",
    BMO_WEB_OUTPUT_DIR: OUTPUT
  });

  return join(APP, OUTPUT);
}

async function keptConsole(place: string): Promise<Placed> {
  const placed = await builtOnce(buildStore(), CONSOLES, consoleSource(REPOSITORY), place, buildConsole);

  // A build taken from the store may stand beside another still writing this folder.
  if (!placed.fromStore) rmSync(join(APP, OUTPUT), { recursive: true, force: true });

  return placed;
}

const BUILDS: Record<string, (place: string) => Promise<Placed>> = {
  console: keptConsole,
  server: (place) => builtOnce(buildStore(), SERVERS, serverSource(REPOSITORY), place, buildServer)
};

if (import.meta.main) {
  const [what = "", place] = process.argv.slice(2);
  const build = BUILDS[what];

  if (build === undefined || place === undefined) throw new Error("usage: kept-build.ts <console|server> <place>");

  writeFileSync(`${resolve(place)}.started`, "");
  await build(resolve(place));
}
