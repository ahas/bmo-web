import { afterAll, expect, test } from "bun:test";

import { readRoomPlace } from "../../../apps/web/server/utils/room-place";
import { manifestOf } from "../../support/console-manifest";

import type { AttachedBundle } from "../../../apps/web/server/utils/console-manifests";

// The place of a held room (docs/web.md, 「A room a unit holds」).

const asked: { path: string; headers: Headers }[] = [];
let answer: () => Response = () => Response.json({ place: null });
const served = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);

    asked.push({ path: `${url.pathname}${url.search}`, headers: request.headers });

    return answer();
  }
});

afterAll(() => void served.stop(true));

function bundle(name: string, fields: Record<string, unknown> = {}): AttachedBundle {
  return {
    manifest: manifestOf(name, { sidebarUnread: { path: "/count", field: "unread" }, ...fields }),
    unit: { address: `http://127.0.0.1:${served.port}`, token: `token-${name}` },
    words: {}
  };
}

const member = { name: "member-a", id: 7, administrator: false };

test("the holding unit alone is asked with the reader's own key, and its place is answered", async () => {
  asked.length = 0;
  answer = () => Response.json({ place: "/desk/3" });

  expect(await readRoomPlace(member, "desk", -41, [bundle("mail"), bundle("desk")])).toBe("/desk/3");
  expect(asked.map((one) => one.path)).toEqual(["/count?room=-41"]);
  expect(asked[0]!.headers.get("authorization")).toBe("Bearer token-desk");
  expect(asked[0]!.headers.get("owner-key")).toBe("7");
  expect(asked[0]!.headers.get("owner-role")).toBe("member");
});

test("no place comes of a unit that is not attached, that the reader may not open, or whose answer fails or leaves its screen", async () => {
  asked.length = 0;
  answer = () => Response.json({ place: "/desk/3" });

  expect(await readRoomPlace(member, "desk", 5, [bundle("mail")])).toBeNull();
  expect(await readRoomPlace(member, "desk", 5, [bundle("desk", { role: "administrator" })])).toBeNull();
  expect(asked).toEqual([]);

  answer = () => Response.json({ place: "/desk/3" }, { status: 403 });
  expect(await readRoomPlace(member, "desk", 5, [bundle("desk")])).toBeNull();

  for (const place of [undefined, null, 3, "/mail/3", "/desks", "/desk/../mail", "/desk/3?embed=1", "/desk/3#top"]) {
    answer = () => Response.json({ place });
    expect(await readRoomPlace(member, "desk", 5, [bundle("desk")])).toBeNull();
  }
});
