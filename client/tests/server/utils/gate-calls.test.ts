import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

import { CONSOLE_MANIFEST_ROUTE } from "bmo-ui/shared/console-manifest";

// The calls the console makes of the gate, as the gate's own test lists them (bmo-gate, tests/server/callers.rs):
// change this list, that one and the gate's `relations.toml` together. The last one is asked of every unit.
const LISTED = [
  "GET /gates",
  "GET /judgements?roomId=1",
  "GET /events",
  "GET /documents/translations/parts?document=a&version=b&target=ko",
  "GET /documents/translations/state?document=a&target=ko",
  "POST /translations",
  "POST /documents/translations",
  "GET /console-manifest"
];

const SERVER = join(import.meta.dir, "../../../apps/web/server");

// The one file naming every unit, which calls none.
const NAMES_ONLY = "utils/console-key.ts";

const CALLS = new Set(["unitFetch", "unitBytes"]);

// The path a call's argument names, without its query; null where what stands before the query is not written out.
function pathOf(node: ts.Node | undefined): string | null {
  if (node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) return node.text.split("?")[0]!;

  return node !== undefined && ts.isTemplateExpression(node) && node.head.text.includes("?") ? node.head.text.split("?")[0]! : null;
}

// The method a call's request names, `GET` where it names none; null where it is not written out.
function methodOf(init: ts.Expression | undefined): string | null {
  if (init === undefined || init.getText() === "undefined") return "GET";
  if (!ts.isObjectLiteralExpression(init)) return null;

  const named = init.properties.find((property) => property.name?.getText() === "method");

  if (named === undefined) return "GET";

  return ts.isPropertyAssignment(named) && ts.isStringLiteral(named.initializer) ? named.initializer.text : null;
}

// The gate calls one file makes, and every use of the gate's name or address the reading does not follow.
function gateCallsIn(file: string, text: string): { calls: string[]; unread: string[] } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const aliases = new Set<string>();
  const calls: string[] = [];
  const unread: string[] = [];
  const isGate = (node: ts.Node): boolean => (ts.isStringLiteral(node) && node.text === "GATE") || (ts.isIdentifier(node) && aliases.has(node.text));

  // A use of the unit's name: a call of the unit, or the look-up of its address.
  const named = (node: ts.Node): void => {
    const parent = node.parent;
    const called = ts.isCallExpression(parent) && parent.arguments[0] === node ? parent.expression.getText() : "";

    if (called === "unitAt") return;

    const [, asked, init] = CALLS.has(called) ? (parent as ts.CallExpression).arguments : [];
    const [method, path] = [methodOf(init), pathOf(asked)];

    if (method === null || path === null) unread.push(`${file}: ${parent.getText()}`);
    else calls.push(`${method} ${path}`);
  };

  const read = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && node.initializer !== undefined && isGate(node.initializer)) {
      aliases.add(node.name.getText());

      return;
    }

    if (isGate(node)) named(node);

    // A call made of the unit's address itself is a plain read, as the event stream's is.
    if (ts.isTemplateExpression(node) && node.head.text === "" && node.templateSpans[0]!.expression.getText().endsWith(".address")) {
      const path = node.templateSpans.length === 1 ? node.templateSpans[0]!.literal.text.split("?")[0]! : "";

      if (path === "") unread.push(`${file}: ${node.getText()}`);
      else calls.push(`GET ${path}`);
    }

    ts.forEachChild(node, read);
  };

  read(source);

  return { calls, unread };
}

test("the gate is called for what the shared list names, and no more", () => {
  const found = [`GET ${CONSOLE_MANIFEST_ROUTE}`];
  const unread: string[] = [];

  for (const file of new Bun.Glob("**/*.ts").scanSync(SERVER)) {
    const text = file === NAMES_ONLY ? "" : readFileSync(join(SERVER, file), "utf8");

    if (!text.includes('"GATE"')) continue;

    const read = gateCallsIn(file, text);

    found.push(...read.calls);
    unread.push(...read.unread);
  }

  expect(unread, "a use of the gate this test cannot read").toEqual([]);
  expect([...new Set(found)].sort(), "change this list, the gate's tests/server/callers.rs and its relations.toml together").toEqual(
    LISTED.map((call) => call.split("?")[0]!).sort()
  );
});
