import { expect, test } from "bun:test";

import { languageNameIn } from "../../../apps/web/shared/languages";

test("a tag an outside repository wrote badly is shown as it is, not thrown on", () => {
  expect(languageNameIn("ko", "en")).toBe("Korean");
  expect(languageNameIn("ko--kr", "en")).toBe("ko--kr");
});
