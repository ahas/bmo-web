import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

import "../../support/nitro";
import { wording } from "../../../apps/web/shared/wording";
import { createTodoTag, putTodoTags } from "../../../apps/web/server/utils/todo-tags";

// The global queue's tag calls on bmo-job (docs/web.md, the TODO panel's section), against a stand-in of it.

const HELD: Record<string, { account: number | null; scope: string | null }> = {
  "5": { account: 2, scope: null },
  "6": { account: null, scope: "project:1" },
  "7": { account: null, scope: null },
  "8": { account: 2, scope: "7" }
};

let asked: { method: string; path: string; body: unknown }[] = [];
let refused: { itemId: number; code: string; error: string }[] = [];
let jobs: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  jobs = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const { pathname } = new URL(request.url);

      asked.push({ method: request.method, path: pathname, body: request.method === "PATCH" ? await request.json() : null });
      if (request.method === "POST") return Response.json({ code: "duplicate-tag", error: "Taken." }, { status: 422 });
      if (request.method === "PATCH") return Response.json({ changed: [], refused });

      return Response.json(HELD[pathname.split("/").at(-1)!]);
    }
  });
  process.env.JOB_ADDRESS = `http://127.0.0.1:${jobs.port}`;
});

beforeEach(() => {
  asked = [];
  refused = [];
});

afterAll(async () => {
  delete process.env.JOB_ADDRESS;
  await jobs.stop(true);
});

describe("the tags put on an item", () => {
  test("are merged into its labels, which keeps every other one, and none takes the label off", async () => {
    await putTodoTags(5, { ids: ["a", "b"] });
    await putTodoTags(5, { ids: [] });

    expect(asked.filter((one) => one.method === "PATCH")).toEqual([
      { method: "PATCH", path: "/items", body: { ids: [5], labels: { tags: "a,b" } } },
      { method: "PATCH", path: "/items", body: { ids: [5], labels: { tags: null } } }
    ]);
  });

  test("are refused for a scope's item and one of no account, and nothing is written", async () => {
    for (const id of [6, 7]) await expect(putTodoTags(id, { ids: ["a"] })).rejects.toMatchObject({ statusCode: 400 });

    expect(asked.map((one) => one.method)).toEqual(["GET", "GET"]);
  });

  test("are written for an item whose scope is a room's id", async () => {
    await putTodoTags(8, { ids: ["a"] });

    expect(asked.filter((one) => one.method === "PATCH").at(-1)?.body).toEqual({ ids: [8], labels: { tags: "a" } });
  });

  test("say why bmo-job refused them", async () => {
    refused = [{ itemId: 5, code: "unknown-tag", error: "No such tag." }];

    await expect(putTodoTags(5, { ids: ["gone"] })).rejects.toMatchObject({ statusCode: 409, message: wording("job.error.unknown_tag") });
  });

  test("say why a name already taken was refused", async () => {
    await expect(createTodoTag({ name: "taken", color: "red" })).rejects.toMatchObject({ message: wording("job.error.duplicate_tag") });
  });
});
