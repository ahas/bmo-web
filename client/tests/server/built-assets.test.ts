import { afterAll, describe, expect, test } from "bun:test";

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The check a production build ends on: it fails where a file the build must hold is missing from its output or
// stands empty, and names that file.

const SCRIPT = new URL("../../apps/web/scripts/built-assets.ts", import.meta.url).pathname;
const FILES = [
  "public/live-talk/vad.worklet.bundle.min.js",
  "public/live-talk/silero_vad_v5.onnx",
  "public/live-talk/ort-wasm-simd-threaded.mjs",
  "public/live-talk/ort-wasm-simd-threaded.wasm",
  "public/licenses.txt",
  "server/licenses.txt"
];
const folder = mkdtempSync(join(tmpdir(), "built-assets-"));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

// The check run over an output folder holding each file with the words given for it, a file given none left out.
function checked(name: string, words: (file: string) => string | null, offers = '{"vue":["ref"]}'): { code: number; said: string } {
  const output = join(folder, name);
  mkdirSync(join(output, "public", "live-talk"), { recursive: true });
  mkdirSync(join(output, "server"));
  writeFileSync(join(output, "console-offers.json"), offers);

  for (const file of FILES) {
    const held = words(file);

    if (held !== null) writeFileSync(join(output, file), held);
  }

  const ran = Bun.spawnSync([process.execPath, SCRIPT], { cwd: folder, env: { ...process.env, BMO_WEB_OUTPUT_DIR: name } });

  return { code: ran.exitCode, said: ran.stderr.toString() };
}

describe("the built files check", () => {
  test("passes a build that holds every file", () => {
    expect(checked("whole", () => "held")).toEqual({ code: 0, said: "" });
  });

  test("fails a build that lacks a file and names it alone", () => {
    const { code, said } = checked("lacking", (file) => (file === FILES[1] ? null : "held"));

    expect(code).toBe(1);
    expect(said).toContain(FILES[1]!);
    expect(said.trim().split("\n")).toHaveLength(1);
  });

  test("fails a build that lacks a licence notice", () => {
    const { code, said } = checked("unnoticed", (file) => (file === "server/licenses.txt" ? null : "held"));

    expect(code).toBe(1);
    expect(said).toContain("server/licenses.txt");
  });

  test("fails a build that holds an empty file and names it", () => {
    const { code, said } = checked("empty", (file) => (file === FILES[3] ? "" : "held"));

    expect(code).toBe(1);
    expect(said).toContain(FILES[3]!);
  });

  test("fails a build whose table of what it offers holds nothing", () => {
    const { code, said } = checked("unoffered", () => "held", "{}");

    expect(code).toBe(1);
    expect(said).toContain("console-offers.json");
  });
});
