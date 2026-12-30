import { describe, expect, test } from "bun:test";

import { boardReads } from "../../../apps/web/app/domain/board-reads";

// Reads answered only when the test says so: `shown` takes each answer a read puts in, as the panel's reads do.
function stand() {
  const reads = boardReads();
  const shown: string[] = [];
  const answers: ((answer: string) => void)[] = [];
  const ask = (question: string) =>
    reads.ask(question, async (cut) => {
      const answer = await new Promise<string>((resolve) => answers.push(resolve));

      if (!cut.aborted) shown.push(answer);
    });

  return { reads, shown, answers, ask };
}

describe("the board's reads", () => {
  test("show the first answer however much news comes, and read once more after it", async () => {
    const { reads, shown, answers, ask } = stand();
    const first = ask("list");
    const later = [ask("list"), ask("list"), ask("list")];

    expect(answers).toHaveLength(1);
    answers[0]!("first");
    await first;

    expect(shown).toEqual(["first"]);
    expect(answers).toHaveLength(2);
    answers[1]!("second");
    await Promise.all(later);

    expect(shown).toEqual(["first", "second"]);
    expect(answers).toHaveLength(2);
    expect(reads.reading()).toBe(false);
  });

  test("never put in the answer of another question, nor read it again", async () => {
    const { shown, answers, ask } = stand();
    const old = [ask("before"), ask("before")];
    const asked = ask("after");

    await Promise.all(old);
    answers[1]!("after");
    await asked;
    answers[0]!("before");
    await Bun.sleep(0);

    expect(shown).toEqual(["after"]);
    expect(answers).toHaveLength(2);
  });

  test("put nothing in once cut", async () => {
    const { reads, shown, answers, ask } = stand();
    const asked = ask("list");

    reads.cut();
    await asked;
    answers[0]!("late");
    await Bun.sleep(0);

    expect(shown).toEqual([]);
    expect(reads.reading()).toBe(false);
  });
});
