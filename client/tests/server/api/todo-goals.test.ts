import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import "../../support/nitro";
import { deleteTodoGoal, moveTodoGoals, readTodoGoals } from "../../../apps/web/server/utils/todo-goals";

// The global queue's goal calls on bmo-job (docs/web.md, the TODO panel's section), against a stand-in of it.

const goal = (id: string, account: number | null, scope: string | null) => ({ id, account, scope, title: id, why: "", dueAt: null, state: "planned", position: 1, repositories: [], progress: { done: 0, total: 0 } });

let asked: { path: string; body: unknown }[] = [];
let jobs: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  jobs = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const url = new URL(request.url);

      asked.push({ path: `${url.pathname}${url.search}`, body: request.method === "POST" ? await request.json() : null });

      if (url.pathname === "/goals/goal-of-a-project") return Response.json(goal("goal-of-a-project", null, "project:1"));
      if (url.pathname === "/goal-moves") return Response.json({ changed: [], refused: [{ itemId: 8, code: "goal-done", error: "The goal is done." }] });

      return Response.json({ items: [goal("goal-own", 2, null), goal("goal-of-a-project", null, "project:1")], more: false });
    }
  });
  process.env.JOB_ADDRESS = `http://127.0.0.1:${jobs.port}`;
});

afterAll(async () => {
  delete process.env.JOB_ADDRESS;
  await jobs.stop(true);
});

describe("the global queue's goals", () => {
  test("the list asks for a member's account alone and holds no scope's goal", async () => {
    asked = [];

    expect((await readTodoGoals(2, 2)).map((one) => one.id)).toEqual(["goal-own"]);
    expect(asked.map((one) => one.path)).toEqual(["/goals?account=2"]);
  });

  test("a scope's goal is not deleted here", async () => {
    asked = [];

    await expect(deleteTodoGoal("goal-of-a-project")).rejects.toMatchObject({ statusCode: 404 });
    expect(asked).toHaveLength(1);
  });

  test("a move is sent as a person's, a null goal kept, and each refusal said", async () => {
    asked = [];

    const refused = await moveTodoGoals({ ids: [7, 8], goal: null, byPerson: false });

    expect(asked.map((one) => one.body)).toEqual([{ ids: [7, 8], goal: null, byPerson: true }]);
    expect(refused.map(({ id, code }) => ({ id, code }))).toEqual([{ id: 8, code: "goal-done" }]);
  });
});
