import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

// Fails a production build whose output lacks a file the console loads by its address while it runs
// (docs/web.md, 「Live talk」). The names stand here by themselves, so the check holds whatever puts the files there.
// The licence notices (docs/web.md, 「Running as a service」) are held the same way.
const FILES = [
  "public/live-talk/vad.worklet.bundle.min.js",
  "public/live-talk/silero_vad_v5.onnx",
  "public/live-talk/ort-wasm-simd-threaded.mjs",
  "public/live-talk/ort-wasm-simd-threaded.wasm",
  "public/licenses.txt",
  "server/licenses.txt"
];
const output = resolve(process.env.BMO_WEB_OUTPUT_DIR ?? ".output");
const missing = FILES.filter((file) => !statSync(join(output, file), { throwIfNoEntry: false })?.size);

for (const file of missing) console.error(`the build lacks ${join(output, file)}`);

// What the console offers a bundle, which the fit program reads (docs/web.md, 「Screens a unit brings」).
const offers = join(output, "console-offers.json");
const offered = statSync(offers, { throwIfNoEntry: false })?.size ? Object.keys(JSON.parse(readFileSync(offers, "utf8")) as object).length : 0;

if (offered === 0) console.error(`the build lacks ${offers}`);

if (missing.length > 0 || offered === 0) process.exit(1);
