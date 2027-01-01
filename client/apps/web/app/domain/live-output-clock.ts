import { heardTime } from "./live-spectrum";

import type { HeardContext } from "./live-spectrum";

// The one clock of a talk's output: when what reaches the ear now stood on the sound context. Android gives a device's
// own estimate of its delay, which can stand far over the real one, so there the delay is held under a limit.

const LIMIT_SECONDS = 0.08;
// A Bluetooth headset's real delay is longer.
const WIRELESS_LIMIT_SECONDS = 0.15;

/** What the talk's record keeps of the output's delay. */
export interface OutputDelay {
  // As the browser tells it, and as it is used.
  outputMs: number;
  heardMs: number;
  wireless: boolean;
}

export interface OutputClock {
  heard: () => number;
  delay: () => OutputDelay;
}

export type AudioDevices = Pick<MediaDevices, "enumerateDevices" | "addEventListener">;

export function outputClock(context: HeardContext, android: boolean, devices: AudioDevices, signal: AbortSignal): OutputClock {
  let wireless = false;
  const look = async (): Promise<void> => {
    const found = await devices.enumerateDevices().catch(() => []);

    wireless = found.some(({ kind, label }) => kind === "audioinput" && /bluetooth/i.test(label));
  };

  devices.addEventListener("devicechange", () => void look(), { signal });
  void look();

  const held = (at: number): number => (android ? Math.max(at, context.currentTime - (wireless ? WIRELESS_LIMIT_SECONDS : LIMIT_SECONDS)) : at);
  const msBehind = (at: number): number => Math.round((context.currentTime - at) * 1000);

  return {
    heard: () => held(heardTime(context)),
    delay: () => {
      const told = heardTime(context);

      return { outputMs: msBehind(told), heardMs: msBehind(held(told)), wireless };
    }
  };
}
