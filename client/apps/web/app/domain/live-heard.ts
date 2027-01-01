import type { LiveSocketWord, LiveVoicePhase } from "#shared/live-talk";

// Where the line sounding on this device is at the ear, told on the talk's socket (docs/web.md, 「Live talk」). The
// line is looked at while it sounds, so running dry and giving way to another sound are told as standing.

export const HEARD_LOOK_MS = 100;
const AGAIN_MS = 1_000;
const DRIFT_SECONDS = 0.08;
// A line a look has not found further on for this long stands.
const STILL_MS = 50;

export interface HeardDeps {
  // How much of the line the speaker has sounded, and how far behind that the ear is.
  seconds: () => number;
  delaySeconds: () => number;
  // The console server's clock.
  now: () => number;
  every: (ms: number, run: () => void) => () => void;
  say: (word: LiveSocketWord) => void;
}

interface Told {
  phase: LiveVoicePhase;
  second: number;
  at: number;
}

interface Line {
  briefingId: number;
  sounded: number;
  movedAt: number;
  told: Told | null;
  calledOff: () => void;
}

export class HeardTelling {
  private line: Line | null = null;

  constructor(private readonly deps: HeardDeps) {}

  /** The line sounds, at first or again. */
  sounds(briefingId: number): void {
    this.line?.calledOff();
    this.line = { briefingId, sounded: this.deps.seconds(), movedAt: this.deps.now(), told: null, calledOff: this.deps.every(HEARD_LOOK_MS, () => this.look()) };
    this.tell(this.line, "playing");
  }

  /** The talk holds the line where it stands. */
  held(): void {
    if (this.line === null) return;

    this.line.sounded = this.deps.seconds();
    this.line.movedAt = -Infinity;
    this.tell(this.line, "paused");
  }

  look(): void {
    const line = this.line;

    if (line === null) return;

    const sounded = this.deps.seconds();

    if (sounded !== line.sounded) {
      line.sounded = sounded;
      line.movedAt = this.deps.now();
    }

    this.tell(line, this.deps.now() - line.movedAt < STILL_MS ? "playing" : "paused");
  }

  /** Says where the line stands to a socket that has not been told. */
  again(): void {
    if (this.line !== null) this.line.told = null;

    this.look();
  }

  end(): void {
    const line = this.line;

    if (line === null) return;

    this.line = null;
    line.calledOff();
    line.sounded = this.deps.seconds();
    line.told = null;
    this.tell(line, "ended");
  }

  // Said where the phase changes, the place leaves where the last telling leads, or a second has passed.
  private tell(line: Line, phase: LiveVoicePhase): void {
    const at = this.deps.now();
    const second = line.sounded - this.deps.delaySeconds();
    const { told } = line;

    if (told !== null && told.phase === phase && at - told.at < AGAIN_MS) {
      const led = told.second + (phase === "playing" ? (at - told.at) / 1000 : 0);

      if (Math.abs(led - second) <= DRIFT_SECONDS) return;
    }

    line.told = { phase, second, at };
    this.deps.say({ type: "heard", briefingId: line.briefingId, phase, second, at });
  }
}
