import type { JobQuestion, TodoReport, TodoReview } from "#shared/types";

// One thing that happened to an item: a report kept of it, an entry of its review, or a question its job settled.
export type HistoryEntry =
  | { kind: "report"; id: string; at: number; report: TodoReport }
  | { kind: "review"; id: string; at: number; review: TodoReview }
  | { kind: "question"; id: string; at: number; question: JobQuestion };

export interface ItemHistory {
  // How an ended item ended: its latest final report, which stands apart from the past.
  closing: TodoReport | null;
  // Everything else, the latest first.
  entries: HistoryEntry[];
}

// The order of the sources where two entries share a second.
const RANK: Record<HistoryEntry["kind"], number> = { report: 0, review: 1, question: 2 };

function numberOf(entry: HistoryEntry): number {
  if (entry.kind === "report") return entry.report.id;

  return entry.kind === "review" ? entry.review.id : entry.question.id;
}

function laterFirst(a: HistoryEntry, b: HistoryEntry): number {
  return b.at - a.at || RANK[a.kind] - RANK[b.kind] || numberOf(b) - numberOf(a);
}

// A question still open is no part of the past: it stands where it is answered.
export function itemHistory(done: boolean, reports: readonly TodoReport[], reviews: readonly TodoReview[], questions: readonly JobQuestion[]): ItemHistory {
  const closing = done ? ([...reports].filter((report) => report.kind === "final").sort((a, b) => b.at - a.at || b.id - a.id)[0] ?? null) : null;

  const entries: HistoryEntry[] = [
    ...reports.filter((report) => report !== closing).map((report): HistoryEntry => ({ kind: "report", id: `report-${report.id}`, at: report.at, report })),
    ...reviews.map((review): HistoryEntry => ({ kind: "review", id: `review-${review.id}`, at: review.at, review })),
    ...questions.flatMap((question): HistoryEntry[] =>
      question.settledAt === null ? [] : [{ kind: "question", id: `question-${question.id}`, at: question.settledAt, question }]
    )
  ];

  return { closing, entries: entries.sort(laterFirst) };
}
