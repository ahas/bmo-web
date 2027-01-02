import { describe, expect, test } from "bun:test";

import { tagsOfList } from "../../../apps/web/app/domain/todo-tags";

const tag = (id: string, account: number) => ({ id, account, name: id, description: "", color: "sky" as const, position: 1 });
const held = [tag("own", 1), tag("other", 2)];
const ids = (item: { account: number | null; scoped: boolean }, lent: boolean) => tagsOfList(held, item, lent).map((one) => one.id);

describe("the tags offered for an item", () => {
  test("are its account's on the console's panel, and none for a scope's item, whoever's account it carries", () => {
    expect(ids({ account: 1, scoped: false }, false)).toEqual(["own"]);
    expect(ids({ account: 1, scoped: true }, false)).toEqual([]);
  });

  test("are every one a lender hands, its items being of its scope", () => {
    expect(ids({ account: 1, scoped: true }, true)).toEqual(["own", "other"]);
  });
});
