// bmo-job's two reads of items the board is made of, answered over a test's rows as its `docs/api.md` states them
// (「Items」, 「The ended items」).

interface Row {
  id: number;
  state: string;
  queueName: string;
  scope: string | null;
  labels: Record<string, string>;
  mergedInto: number | null;
}

const named = (value: string | null): string[] | null => (value === null ? null : value.split(","));

function labelled(row: Row, label: string | null): boolean {
  if (label === null) return true;

  const [key, value] = label.split("=") as [string, string | undefined];

  return value === undefined ? key in row.labels : row.labels[key] === value;
}

/** `GET /items` without its paging: the rows its filters pick. */
export function itemsAnswered<T extends Row>(rows: readonly T[], query: URLSearchParams): T[] {
  const [states, ids, merged] = [named(query.get("state")), named(query.get("ids")), named(query.get("mergedInto"))];
  const queue = query.get("queueName");

  return rows.filter((row) =>
    (states === null || states.includes(row.state)) &&
    (ids === null || ids.includes(String(row.id))) &&
    (merged === null || merged.includes(String(row.mergedInto))) &&
    (queue === null || row.queueName === queue) &&
    labelled(row, query.get("label")));
}

function carried(row: Row, rows: readonly Row[]): boolean {
  const seen = new Set<number>();
  let at = row.mergedInto;

  while (at !== null && !seen.has(at)) {
    seen.add(at);

    const carrier = rows.find((one) => one.id === at);

    if (carrier === undefined) return false;
    if (carrier.mergedInto === null) return carrier.state !== "done" && carrier.state !== "dropped";

    at = carrier.mergedInto;
  }

  return false;
}

/** `GET /ended-items`. */
export function endedAnswered<T extends Row>(rows: readonly T[], query: URLSearchParams) {
  const queue = query.get("queueName");
  const ended = rows.filter((row) =>
    ["done", "dropped", "merged"].includes(row.state) &&
    (queue === null || row.queueName === queue) &&
    labelled(row, query.get("label")) &&
    !(query.get("serviceScoped") === "false" && /^[a-z][a-z0-9-]*:/.test(row.scope ?? "")));
  const groups = named(query.get("groups"));
  const open = new Set(groups === null ? [""] : (named(query.get("open")) ?? []));
  const keep = new Set((named(query.get("keep")) ?? []).map(Number));
  const limit = Number(query.get("limit") ?? 50);
  const page = (listed: T[], kept: ReadonlySet<number>) => {
    const under: Record<string, number> = Object.fromEntries(["", ...(groups ?? [])].map((group) => [group, 0]));
    const items = listed.toSorted((one, other) => other.id - one.id).filter((row) => {
      const value = groups === null ? "" : (row.labels[query.get("by") ?? ""] ?? "").trim();
      const group = value in under ? value : "";
      const rank = under[group]!;

      under[group] = rank + 1;

      return kept.has(row.id) || (open.has(group) && rank < limit);
    });

    return { items, under };
  };
  const stillCarried = ended.filter((row) => row.state !== "dropped" && row.mergedInto !== null && carried(row, rows));

  return {
    done: page(ended.filter((row) => row.state !== "dropped" && !stillCarried.includes(row)), keep),
    dropped: page(ended.filter((row) => row.state === "dropped"), new Set()),
    carried: stillCarried
  };
}
