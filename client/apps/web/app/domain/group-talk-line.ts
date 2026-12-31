import type { SpokenPlace } from "./live-subtitles";
import type { LiveSocketEvent } from "#shared/live-talk";

// The longest a told place goes on by the clock with no further word of it.
const AHEAD_MS = 1_500;

/** A supervisor's line of a talk of several, as its seat's sound is told of. A server that tells no place leaves it to
 * the clock from the line's start. */
export class SoundedLine {
  // Whether its sound is going on as last told.
  sounding = false;
  private state: SpokenPlace["state"] = "saying";
  private seconds = 0;
  private of: number | null = null;
  private placed = false;
  private toldAt = 0;

  constructor(
    readonly seat: number,
    private readonly now: () => number
  ) {}

  told({ on, atMs, ofMs, whole }: Extract<LiveSocketEvent, { type: "line-sound" }>): void {
    this.seconds = atMs === undefined ? this.reached() : atMs / 1000;
    this.placed = atMs !== undefined;
    this.toldAt = this.now();
    if (ofMs !== undefined) this.of = ofMs === null ? null : ofMs / 1000;
    this.sounding = on;
    this.state = on ? "saying" : whole === true ? "whole" : "cut";
  }

  /** Stands where it is until it is told of again. */
  hold(): void {
    this.seconds = this.reached();
    this.sounding = false;
  }

  cut(): void {
    this.hold();
    if (this.state === "saying") this.state = "cut";
  }

  get unended(): boolean {
    return this.state === "saying";
  }

  place(): SpokenPlace {
    return { seconds: this.reached(), of: this.of, made: this.placed ? this.seconds : null, state: this.state };
  }

  private reached(): number {
    if (!this.sounding) return this.seconds;

    const since = this.now() - this.toldAt;
    const reached = this.seconds + (this.placed ? Math.min(since, AHEAD_MS) : since) / 1000;

    return this.of === null ? reached : Math.min(reached, this.of);
  }
}
