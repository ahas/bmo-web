import { expect, test } from "bun:test";

import { outputClock } from "../../../apps/web/app/domain/live-output-clock";

import type { AudioDevices } from "../../../apps/web/app/domain/live-output-clock";

const NOW = 10;

// A clock over a context that tells this delay, and the microphones it finds.
function clock(delay: number, android: boolean, ...labels: string[]) {
  const context = {
    currentTime: NOW,
    baseLatency: 0,
    outputLatency: delay,
    getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 })
  };
  const found = { labels };
  const devices = Object.assign(new EventTarget(), {
    enumerateDevices: async () => found.labels.map((label) => ({ kind: "audioinput", label }) as MediaDeviceInfo)
  }) as AudioDevices & EventTarget;
  const made = outputClock(context, android, devices, new AbortController().signal);

  return { made, devices, found, behind: () => NOW - made.heard() };
}

const looked = (): Promise<void> => new Promise((done) => setImmediate(done));

test("an Android phone's long delay is held under the limit, a longer one with a Bluetooth headset", async () => {
  const { behind, devices, found, made } = clock(0.4, true, "Speakerphone");

  await looked();
  expect(behind()).toBeCloseTo(0.08);

  found.labels = ["Speakerphone", "Bluetooth headset"];
  devices.dispatchEvent(new Event("devicechange"));
  await looked();

  expect(behind()).toBeCloseTo(0.15);
  expect(made.delay()).toEqual({ outputMs: 400, heardMs: 150, wireless: true });
});

test("a delay under the limit, and another device's, stand as told", async () => {
  const short = clock(0.05, true);
  const desktop = clock(0.4, false);

  await looked();

  expect(short.behind()).toBeCloseTo(0.05);
  expect(desktop.behind()).toBeCloseTo(0.4);
});
