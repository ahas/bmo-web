import { PER_MS } from "./live-sound";

// Whether this microphone's own voice is marked, as the detector judges frame by frame (docs/web.md, 「The talk of
// several」).

// Frames in a row that must pass the start threshold.
const BEGIN_FRAMES = 2;
// How long the voice stays under the end threshold before the mark goes, past the detector's quiet at most pauses.
const RELEASE_MS = 800;

export class VoiceMark {
  private on = false;
  private sure = 0;
  private quiet = 0;

  /** A frame of `samples` samples: `sure` passes the start threshold in force, `voiced` the end one. */
  hear(samples: number, sure: boolean, voiced: boolean): boolean {
    if (!this.on) {
      this.sure = sure ? this.sure + 1 : 0;
      this.on = this.sure >= BEGIN_FRAMES;
      this.quiet = 0;
    } else {
      this.quiet = voiced ? 0 : this.quiet + samples;
      this.on = this.quiet < RELEASE_MS * PER_MS;
      this.sure = 0;
    }

    return this.on;
  }
}
