import { expect, test } from "bun:test";

import { holdTalk, replacedBy } from "../../../apps/web/server/utils/one-talk";

// One live talk for each account (docs/web.md, 「One talk for each account」).

test("a talk replaced long ago is still one, however many talks came after it", () => {
  const socket = { superseded: () => {} };
  const minutes = 60_000;

  holdTalk("late", "first", "first", socket, 0);
  holdTalk("late", "second", "second", socket, 0);
  // A phone that slept notices its broken line only now.
  holdTalk("late", "third", "third", socket, 30 * minutes);

  expect(replacedBy("late", "first")).toBe("third");
});
