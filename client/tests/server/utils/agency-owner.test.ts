import { describe, expect, test } from "bun:test";

import { agencyRoute } from "../../../apps/web/server/utils/agency";
import { fail } from "../../../apps/web/server/utils/fail";
import { wording } from "../../../apps/web/shared/wording";
import { globalsRestoredAfter } from "../../support/globals";
import { testerAdministers } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

import type { H3Event } from "h3";

// Whom a call to the agency acts for: a request handed to the call carries the person signed in on it, and a request
// with nobody signed in is refused before anything goes out (docs/boundary.md, 「Calls the console makes」).

testerAdministers();
globalsRestoredAfter(["requireUserSession"]);

const agency = standIn("AGENCY", () => answer({ ok: true }), { headers: true });
const globals: Record<string, unknown> = globalThis;
const signedIn = globals.requireUserSession;
const requestOf = (): H3Event => ({ context: {} }) as unknown as H3Event;

describe("the owner a call to the agency carries", () => {
  test("a call made for a request carries the person signed in on it", async () => {
    agency.asked.length = 0;
    globals.requireUserSession = signedIn;

    await agencyRoute("GET", "/repositories", undefined, {}, requestOf());

    expect(agency.asked).toHaveLength(1);
    expect(agency.asked[0]!.headers).toMatchObject({ "owner-key": "1", "owner-role": "administrator" });
  });

  test("a request with nobody signed in is refused 401 and the agency is asked nothing", async () => {
    agency.asked.length = 0;
    globals.requireUserSession = async () => {
      throw fail(401, wording("app.error.sign_in_required"));
    };

    const refused = await agencyRoute("GET", "/repositories", undefined, {}, requestOf()).catch((error: unknown) => error);

    expect(refused).toMatchObject({ statusCode: 401 });
    expect(agency.asked).toEqual([]);
  });

  test("a call made for no request is the deployment's own and carries no owner", async () => {
    agency.asked.length = 0;
    globals.requireUserSession = signedIn;

    await agencyRoute("GET", "/repositories");

    expect(agency.asked[0]!.headers).not.toHaveProperty("owner-key");
    expect(agency.asked[0]!.headers).not.toHaveProperty("owner-role");
  });
});
