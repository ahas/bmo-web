import type { LiveBeat } from "#shared/live-talk";

// Where a live talk's sound stopped (docs/web.md, 「The live talk's socket」): each talk's last sound, held across its
// sockets, and what its browser said of itself since. Times and codes alone, never anything said.

const GAP_MS = 2_000;
const TICK_MS = 1_000;
// Longer than the receiver waits for a lost talk.
const KEPT_MS = 10 * 60_000;
// The closes that say the console failed the socket or asked it to come back.
const CONSOLE_CLOSES: ReadonlySet<number> = new Set([1011, 1013]);

export type LiveGapPlace = "phone" | "network" | "console";

export interface LiveGap extends Omit<LiveBeat, "n"> {
  where: LiveGapPlace;
  // None where the console started since the sound stopped, which then lasted an unknown time.
  gapMs: number | null;
  // How late the console's own timer ran at its worst meanwhile.
  lateMs: number;
  uptimeMs: number;
}

type Said = Omit<LiveBeat, "n">;

interface Talk {
  soundAt: number | null;
  touchedAt: number;
  lateMs: number;
  // The gap the sound is back from, told at the next beat.
  gap: { ms: number | null; lateMs: number } | null;
  said: Said;
}

const NOTHING: Said = { sleptMs: 0, unmadeMs: 0, hidden: false, offline: false, broke: null };

/** Two beats' words as one. */
export function joinedBeats(one: Said, next: Said): Said {
  return {
    sleptMs: Math.max(one.sleptMs, next.sleptMs),
    unmadeMs: Math.max(one.unmadeMs, next.unmadeMs),
    hidden: one.hidden || next.hidden,
    offline: one.offline || next.offline,
    broke: next.broke ?? one.broke
  };
}

function placeOf(gapMs: number, lateMs: number, said: Said): LiveGapPlace {
  if (Math.max(said.sleptMs, said.unmadeMs) >= gapMs / 2) return "phone";
  if (lateMs >= gapMs / 2 || (said.broke !== null && CONSOLE_CLOSES.has(said.broke))) return "console";

  return "network";
}

export class LiveGaps {
  private readonly talks = new Map<string, Talk>();
  private tickedAt: number | null = null;

  constructor(private readonly startedAt: number) {}

  /** A socket of the talk stands; `again` where its browser has sent the talk's sound before. */
  join(key: string, again: boolean, now: number): void {
    if (this.talks.has(key)) return;

    const talk = this.talk(key, now);

    // Sound sent before and unknown here was sent to a console that has stopped since.
    if (again) talk.gap = { ms: null, lateMs: 0 };
  }

  /** Sound that came at `now`, more of it following up to `until`. */
  sound(key: string, now: number, until = now): void {
    const talk = this.talk(key, now);
    const ms = talk.soundAt === null ? 0 : now - talk.soundAt;

    if (ms >= GAP_MS) {
      talk.gap = { ms, lateMs: Math.max(talk.lateMs, this.lateAt(now)) };
    } else if (talk.gap === null) {
      talk.said = NOTHING;
    }

    talk.soundAt = until;
    talk.touchedAt = until;
    talk.lateMs = 0;
  }

  /** The gap the sound is back from, where this beat is the first to follow it. */
  beat(key: string, said: Said, now: number): LiveGap | null {
    const talk = this.talk(key, now);
    const { gap } = talk;

    talk.said = joinedBeats(talk.said, said);
    talk.touchedAt = now;

    // The console's start is known before any sound of the talk has come back.
    if (gap === null || talk.soundAt === null) return null;

    const told = talk.said;
    const where = gap.ms === null ? "console" : placeOf(gap.ms, gap.lateMs, told);

    talk.gap = null;
    talk.said = NOTHING;

    return { where, gapMs: gap.ms, lateMs: gap.lateMs, uptimeMs: now - this.startedAt, ...told };
  }

  forget(key: string): void {
    this.talks.delete(key);
  }

  /** Called every second: how late it is says how long the console stood still. */
  tick(now: number): void {
    const late = this.lateAt(now);

    this.tickedAt = now;

    for (const [key, talk] of this.talks) {
      if (now - talk.touchedAt > KEPT_MS) this.talks.delete(key);
      else talk.lateMs = Math.max(talk.lateMs, late);
    }
  }

  private lateAt(now: number): number {
    return this.tickedAt === null ? 0 : Math.max(now - this.tickedAt - TICK_MS, 0);
  }

  private talk(key: string, now: number): Talk {
    let talk = this.talks.get(key);

    if (talk === undefined) {
      talk = { soundAt: null, touchedAt: now, lateMs: 0, gap: null, said: NOTHING };
      this.talks.set(key, talk);
    }

    return talk;
  }
}

export const liveGaps = new LiveGaps(Date.now() - process.uptime() * 1000);

setInterval(() => liveGaps.tick(Date.now()), TICK_MS).unref();
