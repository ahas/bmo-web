import { describe, expect, test } from "bun:test";

import { itemHistory } from "../../../apps/web/app/domain/item-history";

import type { JobQuestion, TodoReport, TodoReview } from "../../../apps/web/shared/types";

// Everything that happened to an item, as one list (docs/web.md, the TODO modal).

const report = (id: number, kind: TodoReport["kind"], at: number): TodoReport => ({ id, kind, body: "body", actor: "unit-a", at });

const review = (id: number, at: number): TodoReview => ({ id, kind: "pass", stage: 1, round: 1, body: "body", actor: "unit-a", check: null, job: null, at });

const question = (id: number, settledAt: number | null): JobQuestion => ({
  id, todoId: 1, asker: "unit-a", answerer: null, question: "question", options: [], recommended: null, recommendation: null, why: "", askedAt: 1,
  dueAt: null, chosen: null, pausedLeft: null, settledAt, settledBy: settledAt === null ? null : "owner", answer: null
});

const reports = [report(1, "final", 10), report(2, "held", 30), report(3, "final", 40), report(4, "progress", 20)];
const reviews = [review(1, 40), review(2, 15), review(3, 40)];
const questions = [question(1, 40), question(2, null), question(3, 5)];

describe("an item's history", () => {
  test("keeps everything it is handed once, the latest first, and leaves an open question out", () => {
    const { closing, entries } = itemHistory(false, reports, reviews, questions);

    expect(closing).toBeNull();
    expect(entries.map((entry) => entry.id)).toEqual([
      "report-3", "review-3", "review-1", "question-1", "report-2", "report-4", "review-2", "report-1", "question-3"
    ]);
  });

  test("sets the latest final report of an ended item apart", () => {
    const { closing, entries } = itemHistory(true, reports, [], []);

    expect(closing?.id).toBe(3);
    expect(entries.map((entry) => entry.id)).toEqual(["report-2", "report-4", "report-1"]);
  });
});
