import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

import ts from "typescript";

import { isBuried, svgColours } from "../apps/web/shared/icon-paint";

// Every icon the console names is one an installed set holds and shows on both screens, light and dark
// (docs/web.md, 「Icons come from Material Symbols」).

const APP = join(import.meta.dir, "..", "apps", "web");
const LAYER = dirname(Bun.resolveSync("bmo-ui/package.json", APP));
const SVG = 'xmlns="http://www.w3.org/2000/svg"';

interface IconSet {
  icons: Record<string, { body: string }>;
  aliases?: Record<string, { parent: string }>;
}

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

const sets = new Map<string, IconSet | null>();

function installed(prefix: string): IconSet | null {
  let set = sets.get(prefix);

  if (set === undefined) {
    set = null;
    for (const from of [APP, LAYER]) {
      try {
        set = require(Bun.resolveSync(`@iconify-json/${prefix}/icons.json`, from)) as IconSet;
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== "ERR_MODULE_NOT_FOUND") throw error;
      }
    }
    sets.set(prefix, set);
  }

  return set;
}

function bodyOf(set: IconSet, name: string): string | null {
  const parent = set.aliases?.[name]?.parent;

  return set.icons[name]?.body ?? (parent === undefined ? null : bodyOf(set, parent));
}

/** The set and the icon's own name, of `set:name` or of `i-set-name`, whose set is the longest one installed. */
function split(named: string): [IconSet, string] | null {
  if (named.includes(":")) {
    const [prefix, name] = named.split(":") as [string, string];
    const set = installed(prefix);

    return set === null ? null : [set, name];
  }

  const words = named.slice(2).split("-");

  for (let at = words.length - 1; at > 0; at--) {
    const set = installed(words.slice(0, at).join("-"));

    if (set !== null) return [set, words.slice(at).join("-")];
  }

  return null;
}

function seen(markup: string): boolean {
  const colours = svgColours(markup);

  return colours !== null && !isBuried(colours);
}

/** What is wrong with drawing an icon by this name, or null. */
function fault(named: string): string | null {
  const found = split(named);

  if (found === null) return "no installed set";

  const body = bodyOf(...found);

  if (body === null) return "not in its set";

  if (body.includes("currentColor")) return null;

  // A gradient's marks are judged by the colours it runs between, which a picture's paint leaves unread.
  const stops = [...body.matchAll(/stop-color="(#[0-9a-fA-F]+)"/g)].map((match) => match[1]!);

  return seen(stops.length > 0 ? drawn(stops) : `<svg ${SVG}>${body}</svg>`) ? null : "lost on a background";
}

function drawn(paints: string[]): string {
  return `<svg ${SVG}>${paints.map((paint) => `<path fill="${paint}"/>`).join("")}</svg>`;
}

function namedIn(source: string): string[] {
  const classes = source.matchAll(/["'`](i-[a-z0-9]+(?:-[a-z0-9]+)+)(?=["'`\s])/g);
  const colons = source.matchAll(/\b(?:icon(?:="|="'|: ")|name(?:="|="'))([a-z0-9]+(?:-[a-z0-9]+)*:[a-z0-9]+(?:-[a-z0-9]+)*)["']/g);

  return [...classes, ...colons].map((match) => match[1]!);
}

/** The colours written into a source's own drawings that are lost on a background, a drawing's judged together. */
function lostPaints(source: string): string[] {
  const paints = (text: string): string[] => [...text.matchAll(/(?<![:-])\b(?:fill|stroke)="(#[0-9a-fA-F]+)"/g)].map((match) => match[1]!);
  const drawings = source.match(/<svg[\s\S]*?<\/svg>/g) ?? [];
  const loose = paints(drawings.reduce((rest, drawing) => rest.replace(drawing, ""), source)).map((paint) => [paint]);

  return [...drawings.map(paints), ...loose]
    .filter((group) => group.length > 0 && !seen(drawn(group)))
    .map((group) => group.join(" "));
}

/** The names bmo-ui's file marks are drawn by, a folder's shut and open: the values of its tables and fallbacks. */
async function fileMarks(): Promise<string[]> {
  const source = await Bun.file(join(LAYER, "app/domain/file-icons.ts")).text();
  const names = new Set<string>();

  const walk = (node: ts.Node): void => {
    const value = ts.isPropertyAssignment(node) ? node.initializer : ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ? node.right : null;

    if (value !== null && ts.isStringLiteral(value)) {
      names.add(value.text);
      if (value.text.startsWith("folder-")) names.add(`${value.text}-open`);
    }
    ts.forEachChild(node, walk);
  };

  walk(ts.createSourceFile("file-icons.ts", source, ts.ScriptTarget.Latest, true));

  return [...names].map((name) => `i-material-icon-theme-${name}`);
}

const sources = new Map<string, string>();

for await (const path of new Bun.Glob("{app,shared,server}/**/*.{vue,ts}").scan({ cwd: APP })) {
  sources.set(path, await Bun.file(join(APP, path)).text());
}

describe("the console's icons", () => {
  test("every name the sources draw is held and seen", () => {
    const names = new Set([...sources.values()].flatMap(namedIn));
    const faults = [...names].map((name) => [name, fault(name)]).filter(([, wrong]) => wrong !== null);

    expect(names.size).toBeGreaterThan(100);
    expect(Object.fromEntries(faults)).toEqual({});
  });

  test("every mark a Nuxt UI component draws of its own is named by the console or its layer", async () => {
    const library = dirname(Bun.resolveSync("@nuxt/ui/package.json", APP));
    const drawnByLibrary = new Set<string>();

    for await (const path of new Bun.Glob("dist/runtime/**/*.vue").scan({ cwd: library })) {
      const source = await Bun.file(join(library, path)).text();

      for (const match of source.matchAll(/\bui\.icons\.(\w+)/g)) drawnByLibrary.add(match[1]!);
    }

    const config = sources.get("app/app.config.ts")! + (await Bun.file(join(LAYER, "app/app.config.ts")).text());
    const unnamed = [...drawnByLibrary].filter((key) => !new RegExp(`\\b${key}: "i-`).test(config));

    expect(drawnByLibrary.size).toBeGreaterThan(20);
    expect(unnamed).toEqual([]);
  });

  test("every file and folder mark of the layer is held and seen", async () => {
    const names = await fileMarks();
    const faults = names.map((name) => [name, fault(name)]).filter(([, wrong]) => wrong !== null);

    expect(names).toContain("i-material-icon-theme-folder-base-open");
    expect(Object.fromEntries(faults)).toEqual({});
  });

  test("no colour written into a source's drawing is lost", () => {
    const lost = [...sources].map(([path, source]) => [path, lostPaints(source)] as const).filter(([, found]) => found.length > 0);

    expect(Object.fromEntries(lost)).toEqual({});
  });

  test("a name of a set the console lacks and a drawing in a fixed near black are caught", () => {
    expect(namedIn('<UInput icon="i-logos-github-icon" />')).toEqual(["i-logos-github-icon"]);
    expect(fault("i-logos-github-icon")).toBe("no installed set");
    expect(lostPaints('<svg><path fill="#161614" /></svg>')).toEqual(["#161614"]);
  });
});
