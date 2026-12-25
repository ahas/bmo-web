import { describe, expect, test } from "bun:test";

import { attachedSlots, keepAttachments, MACHINES_SLOT, slotAt, SPEECH_SLOT } from "../../../apps/web/server/utils/slots";

const attachment = (service: string, slot: string, settings?: Record<string, string>) =>
  ({ service, address: `http://${service}.test/`, icon: "", links: [], name: { en: service }, fills: [{ slot, settings }] });

describe("a slot the console asks", () => {
  test("is no unit until a service attaches that fills it, and none again once it is gone", () => {
    keepAttachments([attachment("keeper", MACHINES_SLOT)]);

    expect(slotAt(SPEECH_SLOT)).toBeNull();
    expect(attachedSlots().speech).toBe(false);
    expect(slotAt(MACHINES_SLOT)?.address).toBe("http://keeper.test");

    keepAttachments([attachment("speaker", SPEECH_SLOT)]);

    expect(attachedSlots().speech).toBe(true);
    expect(slotAt(MACHINES_SLOT)).toBeNull();

    keepAttachments([]);
  });

  test("hands the screens a chat road's name, its sign-in sentences and its refusals, by the road's key", () => {
    const words = { "messengers.message.chatter_ask": { en: "ask" }, "messengers.refusal.failed": { en: "unsent" }, "chatter.refusals.unconfigured": { en: "no" } };

    keepAttachments([{ ...attachment("chatter", "receiver/road", { key: "chatter" }), words }]);

    expect(attachedSlots().roads).toEqual({ chatter: { name: { en: "chatter" }, words: { chatter_ask: { en: "ask" } }, refusals: { failed: { en: "unsent" } } } });

    keepAttachments([]);
  });
});

describe("what a service states of its own", () => {
  test("stands as its words for a removal, and as the machines' sentences only for the service that keeps them", () => {
    const removal = { "removal.unit": { en: "Things" }, "removal.kind.thing-kind": { en: "Thing" } };
    const machines = { "machines.join.message.install": { en: "install it" } };

    keepAttachments([
      { ...attachment("things", SPEECH_SLOT), words: { ...removal, "machines.join.message.one_agent": { en: "not the keeper's" } } },
      { ...attachment("keeper", MACHINES_SLOT), words: machines }
    ]);

    expect(attachedSlots().removals).toEqual({ things: { unit: { en: "Things" }, kinds: { "thing-kind": { en: "Thing" } } } });
    expect(attachedSlots().machines).toEqual({ "join.message.install": { en: "install it" } });

    keepAttachments([]);
  });
});
