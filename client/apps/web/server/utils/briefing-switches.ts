import type { BriefingSwitches } from "#shared/types";

/** The receiver's answer of its voice briefing switches as the console answers it (its `docs/api.md`, 「The voice
 * briefing」). */
export function briefingSwitches(read: { on?: unknown; autoplay?: unknown; devicesOffAt?: unknown } | null): BriefingSwitches {
  return {
    on: read?.on !== false,
    autoplay: read?.autoplay !== false,
    devicesOffAt: typeof read?.devicesOffAt === "number" ? read.devicesOffAt : null
  };
}
