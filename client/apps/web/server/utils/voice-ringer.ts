import { exactJson } from "./exact-json";
import { ringVoiceDevices } from "./push";
import { autoPlayed, BRIEFING_MESSAGE_IDS } from "./voice";

import type { SignedIn } from "./accounts";
import type { StreamEvent } from "./unit-stream";
import type { EngineBriefing } from "./voice";

// Ringing the devices that asked for voice notices as a briefing a listener plays by itself finishes
// (docs/web.md, 「Notifications」), fed by the voice engine's `briefing.ended` events.

export interface VoiceRingerDeps {
  /** The account a login signs in as. */
  account: (login: string) => Promise<SignedIn>;
  /** Whether a login's room list holds a room. */
  hears: (login: string, room: number) => Promise<boolean>;
  failed: (error: unknown) => void;
}

export class VoiceRinger {
  private after: number | null = null;

  constructor(private readonly deps: VoiceRingerDeps) {}

  /** The engine's events to ask for: from what is new, then from the last one heard. */
  path(): string {
    return `/events?kinds=briefing.ended${this.after === null ? "" : `&after=${this.after}`}`;
  }

  /** The engine no longer keeps the events after the one last heard. */
  gone(): void {
    this.after = null;
  }

  async heard(events: readonly StreamEvent[]): Promise<void> {
    for (const event of events) {
      if (event.name !== "briefing.ended") continue;

      try {
        const { id, data } = exactJson(event.data, BRIEFING_MESSAGE_IDS) as { id: number; data: EngineBriefing };

        this.after = id;
        if (autoPlayed(data)) await this.ring(data);
      } catch (error) {
        this.deps.failed(error);
      }
    }
  }

  // The device that held the live talk has already sounded its lines.
  private async ring({ chatId, talkAccount }: EngineBriefing): Promise<void> {
    await ringVoiceDevices(async (login) => {
      const { id } = await this.deps.account(login);

      return !(id !== null && id === talkAccount) && (await this.deps.hears(login, chatId));
    });
  }
}
