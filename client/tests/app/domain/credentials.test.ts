import { describe, expect, test } from "bun:test";

import { credentialNumbers } from "../../../apps/web/app/domain/credentials";

import type { CredentialView } from "../../../apps/web/shared/credentials";

function login(reference: string, name: string, owner: CredentialView["owner"], ownerAccount: number | null): CredentialView {
  return { reference, provider: "claude-code", kind: "directory", name, place: 1, state: "open", owner, ownerAccount, ownerUnit: null, ownerUnitName: null, closed: false };
}

describe("the numbers of a read's Claude logins", () => {
  test("count the logins no one owns in the read the deployment answers for itself", () => {
    const items = [login("acct-a", "claude-01", "none", null), login("acct-b", "claude-02", "none", null)];

    expect(credentialNumbers(items, "none").size).toBe(2);
  });

  test("leave the logins no one owns out of a person's read", () => {
    expect(credentialNumbers([login("acct-a", "claude-01", "none", null)], "person").size).toBe(0);
  });
});
