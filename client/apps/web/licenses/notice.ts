import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { gunzipSync } from "node:zlib";

import parseExpression from "spdx-expression-parse";

import { FONT_SUPPLEMENTS, LGPL, LGPL_PACKAGES, NOTICE_ONLY, SUPPLEMENTS, textFile, WITH_SOURCE } from "./policy";
import type { FontSupplement, LgplTerms, LicenceText, Supplement } from "./policy";

// The licence notice of what a build ships, written from the folders of the packages the bundlers took.

const POLICY_FILE = "client/apps/web/licenses/policy.ts";
const TEXT_FILE = /^(licen[cs]e|copying|notice|copyright|third[-_ ]?party)/i;
const TEXT_FOLDER = /^licen[cs]es$/i;
const LICENCE_FILE = /^(licen[cs]e|copying)/i;
// The holder a standard text leaves blank, or names as an example, at the head of its own line.
const BLANK_HOLDER = /^Copyright (\(c\)|\d|<).*\n/gim;
const RULE = "=".repeat(80);
const DIVIDER = "-".repeat(80);

interface Manifest {
  name: string;
  version: string;
  license?: string | { type: string };
  licenses?: { type: string }[];
  author?: string | { name?: string };
  homepage?: string;
  repository?: string | { url?: string };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export interface NoticeInput {
  folders: string[];
  /** The font files the build emits, each at the path it was taken from. */
  fonts?: string[];
  own: ReadonlySet<string>;
  /** Where the console's own source stands, and the commit built: empty where git names none. */
  source: { repository: string; commit: string };
}

/** An LGPL library whose whole folder ships beside the notice, under `license-sources/<name>-<version>/`. */
export interface CopiedSource {
  name: string;
  version: string;
  folder: string;
}

export type Notice = { refusals: string[] } | { text: string; sources: CopiedSource[] };

interface Titled {
  title: string;
  body: string;
}

interface Entry {
  name: string;
  version: string;
  text: string;
  lgpl?: { terms: LgplTerms; folder: string };
}

/** The folder of the installed package a module belongs to, null for a module of no installed package. */
export function packageFolder(moduleId: string): string | null {
  const path = moduleId.replace(/^\0/, "").replace(/\?.*$/s, "");

  return /^(.*\/node_modules\/(?:@[^/]+\/)?[^/.@][^/]*)(?:\/|$)/.exec(path)?.[1] ?? null;
}

function manifestOf(folder: string): Manifest {
  return JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as Manifest;
}

/** The packages the given manifest folders name by a `file:` or `workspace:` address, which are the console's own. */
export function ownPackages(projects: string[]): Set<string> {
  return new Set(
    projects.flatMap((project) => {
      const { dependencies, devDependencies } = manifestOf(project);

      return Object.entries({ ...dependencies, ...devDependencies })
        .filter(([, spec]) => /^(file|workspace):/.test(spec))
        .map(([name]) => name);
    })
  );
}

function read(file: string | URL): string {
  const bytes = readFileSync(file);
  const plain = String(file).endsWith(".gz") ? gunzipSync(bytes) : bytes;

  return plain.toString("utf8").replaceAll("\r\n", "\n").trimEnd();
}

const supplied = ({ title, file }: LicenceText): Titled => ({ title, body: read(file) });

interface Choice {
  ids: string[];
  cost: number;
}

// The licences taken of an expression: of an `OR` the side that asks least, of an `AND` both.
function choose(node: parseExpression.Info, lgplNamed: boolean): Choice | null {
  if ("conjunction" in node) {
    const left = choose(node.left, lgplNamed);
    const right = choose(node.right, lgplNamed);

    if (node.conjunction === "and") {
      return left && right && { ids: [...new Set([...left.ids, ...right.ids])], cost: Math.max(left.cost, right.cost) };
    }

    if (!left || !right) return left ?? right;

    return right.cost < left.cost ? right : left;
  }

  if (node.plus || node.exception) return null;

  const cost = NOTICE_ONLY.has(node.license) ? 0 : WITH_SOURCE.has(node.license) ? 1 : lgplNamed && node.license === LGPL ? 2 : null;

  return cost === null ? null : { ids: [node.license], cost };
}

function allowed(expression: string, lgplNamed: boolean): string[] | null {
  let parsed: parseExpression.Info;

  try {
    parsed = parseExpression(expression);
  } catch {
    return null;
  }

  return choose(parsed, lgplNamed)?.ids ?? null;
}

function declaredLicence({ license, licenses }: Manifest): string | undefined {
  if (typeof license === "string") return license;
  if (license) return license.type;

  return licenses?.map((one) => one.type).join(" OR ");
}

function authorName({ author }: Manifest): string | undefined {
  const name = typeof author === "string" ? author.replace(/<[^>]*>|\([^)]*\)/g, "") : author?.name;

  return name?.trim() || undefined;
}

function address(repository: Manifest["repository"]): string | undefined {
  const url = typeof repository === "string" ? repository : repository?.url;

  return url?.replace(/^git\+/, "").replace(/^git:\/\//, "https://").replace(/^github:/, "https://github.com/");
}

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(folder, entry.name);

      if (entry.name === "node_modules") return [];

      return entry.isDirectory() ? filesUnder(path) : [path];
    })
    .sort();
}

// The licence and notice files a package ships, each under its path in the package.
function shippedTexts(folder: string): Titled[] {
  return readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(folder, entry.name);

      if (entry.isDirectory()) return TEXT_FOLDER.test(entry.name) ? filesUnder(path) : [];

      return TEXT_FILE.test(entry.name) ? [path] : [];
    })
    .sort()
    .map((path) => ({ title: relative(folder, path), body: read(path) }));
}

function standardText(id: string, author: string): Titled {
  const body = read(textFile(`${id}.txt`)).replace(BLANK_HOLDER, "").trim();

  return { title: `${id} licence`, body: `Copyright (c) ${author}\n\n${body}` };
}

// A package's texts, its own licence first filled in where it ships none; null where nothing can fill it.
function textsOf(folder: string, manifest: Manifest, ids: string[], supplement: Supplement): Titled[] | null {
  const shipped = shippedTexts(folder);
  const compiledIn = (supplement.compiledIn ?? []).map(supplied);
  // The LGPL's own texts stand once, at the head of the notice.
  const covered = ids.includes(LGPL) || shipped.some((one) => LICENCE_FILE.test(one.title));

  if (covered) return [...shipped, ...compiledIn];
  if (supplement.licenceText) return [supplied(supplement.licenceText), ...shipped, ...compiledIn];

  const author = authorName(manifest);

  return author ? [...ids.map((id) => standardText(id, author)), ...shipped, ...compiledIn] : null;
}

function block(head: string[], texts: Titled[]): string {
  return [RULE, ...head, ...texts.flatMap((one) => [DIVIDER, one.title, "", one.body])].join("\n");
}

function packageEntry(folder: string, manifest: Manifest): Entry | { refusal: string } {
  const { name, version } = manifest;
  const supplement = SUPPLEMENTS.get(name) ?? {};
  const licence = declaredLicence(manifest) ?? supplement.licence;
  const refusal = (why: string) => ({
    refusal: `${name}@${version} (${licence ?? "no licence"}): ${why}. Decide it in ${POLICY_FILE}.`
  });

  if (supplement.version && supplement.version !== version) {
    return refusal(`its supplement was read from ${supplement.version}, so what this version holds has to be read again`);
  }

  const terms = LGPL_PACKAGES.get(name);
  const ids = licence === undefined ? null : allowed(licence, terms !== undefined);

  if (!ids) return refusal("this licence is not allowed");

  const source = address(manifest.repository);
  const needsSource = ids.some((id) => WITH_SOURCE.has(id));
  const lgpl = terms && ids.includes(LGPL) ? { terms, folder } : undefined;

  if ((needsSource || lgpl) && !source) return refusal("its licence asks for the source's address and its manifest names none");

  const texts = textsOf(folder, manifest, ids, supplement);

  if (!texts) return refusal("it ships no licence text and names no author to fill a standard one with");

  const homepage = manifest.homepage ?? source;
  const head = [`${name} ${version}`, `Licence: ${ids.join(" AND ")}`];

  if (homepage) head.push(`Homepage: ${homepage}`);
  if (needsSource) head.push(`Source code: ${source}`);

  return { name, version, lgpl, text: block(head, texts) };
}

// How an LGPL library's terms are met, or why they cannot be.
function lgplTerms(entry: Entry, source: NoticeInput["source"]): { words: string; readme?: Titled } | { refusal: string } {
  const { name, version } = entry;
  const { terms, folder } = entry.lgpl!;
  const manifest = manifestOf(folder);
  const files = filesUnder(folder).map((path) => relative(folder, path));

  if (terms === "source") {
    const commit = source.commit ? ` (commit ${source.commit})` : "";
    const installed = `client/node_modules/.bun/${name.replace("/", "+")}@${version}/node_modules/${name}/`;

    return {
      words: [
        `The source of ${name} as used here ships with this software:`,
        ...files.map((file) => `  license-sources/${name}-${version}/${file}`),
        "",
        `The application that uses it is open source: ${address(source.repository)}${commit}`,
        `To run it with a changed ${name}: check out that commit, run "bun install --frozen-lockfile" in client/,`,
        `replace the library's files in ${installed},`,
        `and run "bun run build" in client/apps/web/.`
      ].join("\n")
    };
  }

  const libraries = files.filter((file) => /\.so(\.\d+)*$/.test(basename(file)));

  if (libraries.length === 0 || !files.includes("README.md")) {
    return { refusal: `${name}@${version} (${LGPL}): no shared library or README.md in it. Decide it in ${POLICY_FILE}.` };
  }

  return {
    words: [
      `${name} is a shared library of its own, loaded while the software runs. You may replace it with your own build:`,
      ...libraries.map((file) => `  node_modules/${name}/${file}`),
      "",
      `Its source: ${address(manifest.repository)}, version ${version}. README.md below names the libraries it holds.`
    ].join("\n"),
    readme: { title: "README.md", body: read(join(folder, "README.md")) }
  };
}

function fontEntries(fonts: string[]): { claimed: FontSupplement[]; refusals: string[] } {
  const claimed = new Set<FontSupplement>();
  const refusals: string[] = [];

  for (const font of fonts) {
    const folder = packageFolder(font);

    if (folder === null) continue;

    const { name } = manifestOf(folder);
    const claim = FONT_SUPPLEMENTS.find((one) => one.package === name && basename(font).startsWith(one.prefix));

    if (claim) claimed.add(claim);
    else refusals.push(`${name}: no supplement names the licence of its font ${basename(font)}. Decide it in ${POLICY_FILE}.`);
  }

  return { claimed: FONT_SUPPLEMENTS.filter((one) => claimed.has(one)), refusals };
}

/** The notice for the packages in the given folders and the fonts given, or every reason it cannot be written. */
export function writeNotice({ folders, fonts = [], own, source }: NoticeInput): Notice {
  const packages = new Map<string, [string, Manifest]>();

  for (const folder of folders) {
    const manifest = manifestOf(folder);

    if (!own.has(manifest.name)) packages.set(`${manifest.name}@${manifest.version}`, [folder, manifest]);
  }

  const { claimed, refusals } = fontEntries(fonts);
  const lgpl: string[] = [];
  const others: string[] = [];
  const sources: CopiedSource[] = [];

  for (const [, [folder, manifest]] of [...packages].sort(([a], [b]) => a.localeCompare(b, "en"))) {
    const entry = packageEntry(folder, manifest);

    if ("refusal" in entry) {
      refusals.push(entry.refusal);
    } else if (!entry.lgpl) {
      others.push(entry.text);
    } else {
      const met = lgplTerms(entry, source);

      if ("refusal" in met) {
        refusals.push(met.refusal);
        continue;
      }

      const readme = met.readme ? `\n${DIVIDER}\n${met.readme.title}\n\n${met.readme.body}` : "";

      lgpl.push(`${entry.text}\n${DIVIDER}\n${met.words}${readme}`);
      if (entry.lgpl.terms === "source") sources.push({ name: entry.name, version: entry.version, folder });
    }
  }

  if (refusals.length > 0) return { refusals };

  const parts = ["Third-party software notices"];

  if (lgpl.length > 0) {
    parts.push(
      [
        RULE,
        "LGPL LIBRARIES",
        "",
        "This software uses the libraries below. They are covered by the GNU Lesser General Public License,",
        "version 3 or later, which is given here together with the GNU General Public License it builds on."
      ].join("\n"),
      ...lgpl,
      block(
        [],
        [
          { title: "GNU Lesser General Public License, version 3", body: read(textFile("LGPL-3.0.txt")) },
          { title: "GNU General Public License, version 3", body: read(textFile("GPL-3.0.txt")) }
        ]
      ),
      `${RULE}\nOTHER LIBRARIES`
    );
  }

  parts.push(
    ...others,
    ...claimed.map((font) => block([`${font.name} (font)`, `Licence: ${font.licence}`], font.texts.map(supplied)))
  );

  return { text: `${parts.join("\n\n")}\n`, sources };
}
