import { afterAll, describe, expect, test } from "bun:test";

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { ownPackages, packageFolder, writeNotice } from "../../apps/web/licenses/notice";

// The licence notice a build writes: what it refuses to ship and what it must say of what it does ship.

const root = mkdtempSync(join(tmpdir(), "licenses-"));
const SOURCE = { repository: "https://example.com/console.git", commit: "abc1234" };
let made = 0;

afterAll(() => rmSync(root, { recursive: true, force: true }));

// An installed package in a tree of its own, holding the manifest and the files given.
function installed(manifest: Record<string, unknown> & { name: string }, files: Record<string, string> = {}): string {
  const folder = join(root, String(made++), "node_modules", manifest.name);
  const all = { "package.json": JSON.stringify({ version: "1.0.0", ...manifest }), ...files };

  for (const [path, words] of Object.entries(all)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), words);
  }

  return folder;
}

const notice = (folders: string[], fonts: string[] = [], own = new Set<string>()) =>
  writeNotice({ folders, fonts, own, source: SOURCE });

function refused(...folders: string[]): string[] {
  const written = notice(folders);

  return "refusals" in written ? written.refusals : [];
}

function written(...folders: string[]): string {
  const answer = notice(folders);

  if ("refusals" in answer) throw new Error(answer.refusals.join("\n"));

  return answer.text;
}

describe("the licence policy", () => {
  test("refuses a licence it does not allow, naming the package and where to decide", () => {
    const [refusal, ...rest] = refused(
      installed({ name: "strict", license: "GPL-3.0-only" }, { LICENSE: "terms" }),
      installed({ name: "open", license: "MIT" }, { LICENSE: "terms" })
    );

    expect(rest).toEqual([]);
    expect(refusal).toContain("strict@1.0.0 (GPL-3.0-only)");
    expect(refusal).toContain("client/apps/web/licenses/policy.ts");
  });

  test("refuses an LGPL package it does not name", () => {
    const folder = installed({ name: "unnamed", license: "LGPL-3.0-or-later" }, { LICENSE: "terms" });

    expect(refused(folder)[0]).toContain("unnamed@1.0.0");
  });

  test("heads the notice with a named LGPL library, its source, the rebuild steps and both texts", () => {
    const codec = installed(
      { name: "codec-parser", license: "LGPL-3.0-or-later", repository: "git+https://example.com/codec.git" },
      { "index.js": "", "src/parser.js": "" }
    );
    const answer = notice([installed({ name: "aaa", license: "MIT", author: "tester" }), codec]);

    if ("refusals" in answer) throw new Error(answer.refusals.join("\n"));

    expect(answer.sources).toEqual([{ name: "codec-parser", version: "1.0.0", folder: codec }]);
    expect(answer.text.indexOf("codec-parser 1.0.0")).toBeLessThan(answer.text.indexOf("aaa 1.0.0"));

    for (const held of [
      "GNU LESSER GENERAL PUBLIC LICENSE",
      "TERMS AND CONDITIONS",
      "license-sources/codec-parser-1.0.0/index.js",
      "license-sources/codec-parser-1.0.0/src/parser.js",
      `${SOURCE.repository} (commit ${SOURCE.commit})`,
      "bun install --frozen-lockfile",
      "bun run build"
    ]) {
      expect(answer.text).toContain(held);
    }
  });

  test("names the replaceable file of a shared LGPL library", () => {
    const manifest = {
      name: "@img/sharp-libvips-linux-x64",
      license: "LGPL-3.0-or-later",
      repository: "https://example.com/libvips.git"
    };
    const text = written(installed(manifest, { "README.md": "libraries held", "lib/libvips.so.8": "" }));

    expect(text).toContain("node_modules/@img/sharp-libvips-linux-x64/lib/libvips.so.8");
    expect(text).toContain("libraries held");
    expect(refused(installed(manifest, { "README.md": "libraries held" }))).toHaveLength(1);
  });

  test("takes of an OR the side a notice alone meets, and of an AND both", () => {
    const either = installed({ name: "either", license: "(MPL-2.0 OR Apache-2.0)" }, { LICENSE: "terms" });
    const half = installed({ name: "half", license: "GPL-3.0-only OR ISC", author: "tester" });
    const both = installed({ name: "both", license: "MIT AND ISC", author: "tester" });
    const text = written(either, half, both);

    expect(text).toContain("either 1.0.0\nLicence: Apache-2.0\n");
    expect(text).toContain("half 1.0.0\nLicence: ISC\n");
    expect(text).toContain("both 1.0.0\nLicence: MIT AND ISC\n");
    expect(refused(installed({ name: "tied", license: "MIT AND GPL-3.0-only", author: "tester" }))).toHaveLength(1);
  });

  test("fills a missing text with the author's name, and refuses where there is none", () => {
    const text = written(installed({ name: "bare", license: "MIT", author: { name: "tester", url: "https://example.com" } }));

    expect(text).toContain("Copyright (c) tester\n\n");
    expect(text).toContain("Permission is hereby granted");
    expect(text).not.toContain("<copyright holders>");
    expect(refused(installed({ name: "anonymous", license: "MIT" }))[0]).toContain("anonymous@1.0.0");
  });

  test("lists what is compiled into a package beside its own licence, at the version it was read from alone", () => {
    const manifest = { name: "opus-decoder", license: "MIT", author: "tester" };
    const text = written(installed({ ...manifest, version: "0.7.12" }));

    expect(text).toContain("Copyright (c) tester");
    expect(text).toContain("Xiph.Org");
    expect(refused(installed({ ...manifest, version: "0.7.13" }))[0]).toContain("opus-decoder@0.7.13");
  });

  test("asks a source address of a licence that owes the source", () => {
    const manifest = { name: "copyleft", license: "EPL-2.0" };
    const files = { LICENSE: "terms" };

    expect(written(installed({ ...manifest, repository: "github:tester/copyleft" }, files))).toContain(
      "Source code: https://github.com/tester/copyleft"
    );
    expect(refused(installed(manifest, files))).toHaveLength(1);
  });

  test("claims a font by its package and name, and refuses one nothing claims", () => {
    const ui = installed({ name: "bmo-ui" });
    const claimed = notice([ui], [join(ui, "fonts/Pretendard-Bold.woff2")], new Set(["bmo-ui"]));
    const unclaimed = notice([ui], [join(ui, "fonts/Other.woff2")], new Set(["bmo-ui"]));

    expect("text" in claimed && claimed.text).toContain("Reserved Font Name");
    expect("refusals" in unclaimed && unclaimed.refusals[0]).toContain("Other.woff2");
  });
});

describe("what the notice lists", () => {
  test("finds a module's package after its last node_modules, and lists none of the console's own", () => {
    expect(packageFolder("\0/a/node_modules/.bun/x@1/node_modules/@scope/x/dist/x.js?v=1")).toBe(
      "/a/node_modules/.bun/x@1/node_modules/@scope/x"
    );
    expect(packageFolder("/a/app/page.vue")).toBeNull();
    expect(packageFolder("/a/node_modules/.cache/made.js")).toBeNull();

    const project = installed({ name: "app", dependencies: { mine: "file:../mine.tgz", theirs: "^1.0.0" } });
    const answer = notice([installed({ name: "mine" })], [], ownPackages([project]));

    expect([...ownPackages([project])]).toEqual(["mine"]);
    expect("text" in answer && answer.text).not.toContain("mine 1.0.0");
  });
});
