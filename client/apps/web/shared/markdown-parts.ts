import { parseYAML } from "confbox";

/** A markdown document cut into its front matter and its body. The fence is the front matter's own lines, `---` alone on a line
 * opening the file and closing the YAML; what stands between them is read by confbox as YAML. A file with no front
 * matter is all body. */
export function markdownParts(text: string): { front: Record<string, unknown>; body: string } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);

  if (lines[0]?.trim() !== "---") return { front: {}, body: text };

  const closing = lines.findIndex((line, at) => at > 0 && line.trim() === "---");

  if (closing === -1) return { front: {}, body: text };

  let front: unknown;

  try {
    front = parseYAML(lines.slice(1, closing).join("\n"));
  } catch {
    front = {};
  }

  const body = lines.slice(closing + 1).join("\n").replace(/^\n+/, "");

  return { front: front !== null && typeof front === "object" && !Array.isArray(front) ? (front as Record<string, unknown>) : {}, body };
}
