import { describe, expect, test } from "bun:test";

import { VoiceMark } from "../../../apps/web/app/domain/voice-mark";

// This microphone's own mark (docs/web.md, 「The talk of several」).

// 32 ms of sound.
const FRAME = 512;

// `s` passes the start threshold, `v` the end one alone, `.` neither.
function heard(frames: string): string {
  const mark = new VoiceMark();

  return [...frames].map((one) => (mark.hear(FRAME, one === "s", one !== ".") ? "1" : "0")).join("");
}

describe("a voice's mark", () => {
  test("comes with the second sure frame in a row, never with a sound of one frame", () => {
    expect(heard("s.svs.")).toBe("000000");
    expect(heard("ss")).toBe("01");
  });

  test("stays through a short gap and goes 600 ms after the voice", () => {
    expect(heard(`ss${".".repeat(18)}v${".".repeat(19)}`)).toBe(`0${"1".repeat(38)}0`);
  });
});
