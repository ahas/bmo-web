import { afterAll, expect, test } from "bun:test";

import { keepAttachments, MACHINES_SLOT } from "../../../apps/web/server/utils/slots";
import { asked, routeOf } from "../../support/nitro";
import { answer, standIn } from "../../support/units";

import type { JoinView } from "../../../apps/web/shared/attached";

// The invitation as the join page reads it with no sign-in (docs/web.md, 「The join page」): of what the attached
// services state, the machines' sentences of that page alone go out with it.

standIn("WEB_SERVER", () => answer({ state: "open", fullName: "Member A" }));

process.env.WEB_SERVER_TOKEN = "the token";

keepAttachments([
  {
    service: "keeper",
    address: "http://keeper.test",
    icon: "",
    links: [],
    name: { en: "keeper" },
    fills: [{ slot: MACHINES_SLOT }],
    words: { "machines.join.message.install": { en: "install it" }, "machines.app.error.machine_gone": { en: "gone" } }
  }
]);

afterAll(() => {
  delete process.env.WEB_SERVER_TOKEN;
  keepAttachments([]);
});

const read = await routeOf<JoinView>(import("../../../apps/web/server/api/join/[token].get"));

test("carries the join page's sentences and no other of the attached services' words or addresses", async () => {
  const view = await asked(read, { params: { token: "token-a" } });

  expect(view.answer).toEqual({ state: "open", fullName: "Member A", machineWords: { "join.message.install": { en: "install it" } } } as unknown as JoinView);
});
