import { beforeAll, beforeEach, expect, test } from "bun:test";
import { ref } from "vue";

import { useSignOut } from "../../../apps/web/app/domain/signed-login";
import { globalsRestoredAfter } from "../../support/globals";

// A sign-out asked from a screen (docs/web.md, 「Access」).

const session = ref<{ user?: { name: string } } | null>(null);
let asked: string[] = [];
let refused = false;

globalsRestoredAfter(["$fetch", "useUserSession"]);

beforeAll(() => {
  Object.assign(globalThis, {
    $fetch: async (path: string, options: { method: string }) => {
      asked.push(`${options.method} ${path}`);
      if (refused) throw new Error("unreached");
    },
    useUserSession: () => ({ session, clear: async () => void asked.push("DELETE /api/_auth/session") })
  });
});

beforeEach(() => {
  session.value = { user: { name: "account-a" } };
  asked = [];
  refused = false;
});

test("a sign-out asks the server once and the tab forgets the session", async () => {
  await useSignOut()();

  expect(asked).toEqual(["POST /api/auth/logout"]);
  expect(session.value).toBeNull();
});

test("a sign-out the server did not take leaves the session standing", async () => {
  refused = true;

  await expect(useSignOut()()).rejects.toThrow("unreached");
  expect(session.value).toEqual({ user: { name: "account-a" } });
});
