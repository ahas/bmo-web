import { parse } from "unbash";

import type { PipelineNode, Statement } from "unbash";

// A command as one line short enough to name what runs: without the leading change of folder, the wrapper that only
// places the run and the trailing cutting of its output, read off the shell syntax so a `|` inside quotes is never taken for a pipe.

const OUTPUT_CUTTERS: ReadonlySet<string> = new Set(["tail", "head", "cut"]);

export function shortCommand(command: string): string {
  const script = parse(command);

  if (script.errors !== undefined && script.errors.length > 0) return oneLine(command);

  return oneLine(command.slice(startPast(script.commands), endBefore(script.commands) ?? command.length)) || oneLine(command);
}

function oneLine(command: string): string {
  return command.replace(/\\\r?\n/g, " ").replace(/\s+/g, " ").trim();
}

function changesFolder(node: PipelineNode | undefined): boolean {
  return node !== undefined && node.type === "Command" && node.name?.value === "cd";
}

// Where the command starts once the changes of folder it opens with and the placing wrapper are passed.
function startPast(statements: readonly Statement[]): number {
  for (const { pos, command } of statements) {
    const chain = command.type === "AndOr" ? command : null;
    const nodes = chain?.commands ?? [command as PipelineNode];
    const past = nodes.findIndex((one, place) => !changesFolder(one) || chain?.operators[place] === "||");

    if (past !== -1) return placedStart(nodes[past]!) ?? (past > 0 ? nodes[past]!.pos : pos);
  }

  return 0;
}

// Where the run `bmo-testbed run … -- [env NAME=value …]` places starts; undefined where the node is no such wrapper.
function placedStart(node: PipelineNode): number | undefined {
  const first = node.type === "Pipeline" ? node.commands[0] : node;

  if (first === undefined || first.type !== "Command" || first.prefix.length > 0) return undefined;
  if (first.name?.value.split("/").at(-1) !== "bmo-testbed") return undefined;

  const words = first.suffix.filter((part) => part.type === "Word");
  const separator = words.findIndex((word) => word.value === "--");

  if (words[0]?.value !== "run" || separator === -1) return undefined;

  let at = separator + 1;

  if (words[at]?.value === "env") {
    let set = at + 1;

    while (/^[A-Za-z_]\w*=/.test(words[set]?.value ?? "")) set++;

    // `env` with a flag of its own does more than set variables.
    if (!words[set]?.value.startsWith("-")) at = set;
  }

  return words[at]?.pos;
}

// Where the command ends once the cutting of its output is taken off; undefined where nothing is cut.
function endBefore(statements: readonly Statement[]): number | undefined {
  const last = statements.at(-1)?.command;
  const tail = last?.type === "AndOr" ? last.commands.at(-1) : last;

  if (tail === undefined) return undefined;

  const stages = tail.type === "Pipeline" ? [...tail.commands] : [tail];
  let cut = false;

  while (stages.length > 1 && cutsOutput(stages.at(-1)!)) {
    stages.pop();
    cut = true;
  }

  const kept = stages.at(-1)!;
  let end = kept.end;

  // A command keeps its redirects among its words; a group or subshell has them beside it.
  const trailing = kept.type === "Command" ? kept.suffix : kept.type === "Redirected" ? kept.redirects : [];

  for (const part of [...trailing].reverse()) {
    if (part.type !== "Redirect" || !joinsErrors(part)) break;

    end = part.pos;
    cut = true;
  }

  return cut ? end : undefined;
}

// A stage that only trims what it is handed; one that writes its output to a file does more than that.
function cutsOutput(node: PipelineNode): boolean {
  return (
    node.type === "Command" &&
    OUTPUT_CUTTERS.has(node.name?.value ?? "") &&
    node.suffix.every((part) => part.type !== "Redirect" || joinsErrors(part))
  );
}

function joinsErrors(part: { operator: string; descriptor?: unknown; target?: { value: string } }): boolean {
  return part.operator === ">&" && part.target?.value === "1";
}
