import type { SoundEvents, TalkSpeaker, TalkUdp } from "./live-talk";
import type { PieceSpeaker } from "./live-talk-pieces";
import type { UdpSound } from "./udp-sound";
import type { LiveSocketWord, SoundRoad, UdpWord } from "#shared/live-talk";

// The lines of a talk of one heard over UDP (docs/web.md, 「Sound over UDP」): each is asked of the receiver over the
// talk's socket and sent on the connection, its place read off the RTP time of the sound now played. Where the
// connection does not stand, or a line cannot be heard out over it, the piece player sounds it from that place.

const CLOCK_RATE = 48_000;
// The RTP ticks of one frame, whose first sample's time is what the browser tells of it.
const FRAME_TICKS = 480;
const LOOK_MS = 20;
// More made up of a line than this, in ticks, is told of.
const CONCEALED_TICKS = CLOCK_RATE * 0.04;
// Past this with no newer sound, a line is given up on over UDP.
export const STALL_MS = 1_500;

export interface UdpSpeakerDeps {
  connect: (say: (word: UdpWord) => void, stood: (up: boolean) => void) => UdpSound;
  // Shuts the connection's sound off, or lets it through.
  quiet: (on: boolean) => void;
  every: (ms: number, run: () => void) => () => void;
  now: () => number;
}

interface Line {
  url: string;
  events: SoundEvents;
  briefingId: number;
  // The second of the line the request now out began at, or where the line stands while none is.
  from: number;
  // The number of the request now out, and what has been told of it.
  n: number;
  began?: number;
  ended?: number;
  // The line's whole length, once an end of it is told.
  length?: number;
  // How far past `began` the newest sound played is, and when it last moved on.
  heard: number;
  movedAt: number;
  sounded: boolean;
  held: boolean;
  over: boolean;
  // The RTP time read at the look before; null before a request's first look.
  seen?: number | null;
  // What had been made up when the line began to sound, and whether more of it than that was told.
  madeUp?: Promise<number | undefined>;
  told: boolean;
}

// Told once for a line, as it ends or stops.
function tellConcealed(one: Line, sound: UdpSound | null, second: number): void {
  const from = one.madeUp;

  one.madeUp = undefined;

  if (from === undefined || one.told) return;

  void Promise.all([from, sound?.concealed()]).then(([before, now]) => {
    if (before === undefined || now === undefined || now - before <= CONCEALED_TICKS || one.told) return;

    one.told = true;
    one.events.concealed?.({ atMs: Math.round(second * 1000), gapMs: Math.round(((now - before) * 1000) / CLOCK_RATE) });
  });
}

export function udpSpeaker(pieces: PieceSpeaker, deps: UdpSpeakerDeps): TalkSpeaker & TalkUdp {
  let sound: UdpSound | null = null;
  let say: ((word: LiveSocketWord) => void) | null = null;
  // The line sounding over UDP; null while the piece player has it.
  let line: Line | null = null;
  let asked = 0;
  let road: SoundRoad = "websocket";
  let tell: ((road: SoundRoad) => void) | null = null;
  let unwatch = (): void => {};

  const roadIs = (next: SoundRoad): void => {
    if (next === road) return;

    road = next;
    tell?.(next);
  };
  const secondOf = (one: Line): number => {
    if (one.held || one.over || one.heard < 0) return one.from;

    return one.from + (one.heard + FRAME_TICKS) / CLOCK_RATE;
  };
  // Stops the request now out, where one is.
  const cut = (): void => {
    unwatch();
    unwatch = () => {};
    deps.quiet(true);
    say?.({ type: "line-stop" });
  };
  const fallBack = (one: Line): void => {
    const second = secondOf(one);

    tellConcealed(one, sound, secondOf(one));
    cut();
    line = null;
    roadIs("websocket");
    pieces.playFrom(one.url, one.events, second);
  };
  const finish = (one: Line): void => {
    tellConcealed(one, sound, secondOf(one));
    unwatch();
    one.from = secondOf(one);
    one.over = true;
    one.events.ended();
  };
  const look = (): void => {
    const one = line;

    if (one === null || one.held || one.over) return;
    if (!sound?.up) return fallBack(one);

    const at = sound.playing();

    // Nothing plays any more of a line stopped before, so the new one is heard from its first frame.
    if (at === one.seen) deps.quiet(false);
    one.seen = at;

    if (one.began === undefined) return;

    // Signed, so that the clock's wrap and an earlier line's sound both read right.
    const past = at === undefined ? -1 : (at - one.began) | 0;

    if (at !== undefined && past >= -FRAME_TICKS) deps.quiet(false);

    if (past > one.heard) {
      one.heard = past;
      one.movedAt = deps.now();

      if (!one.sounded) {
        one.sounded = true;
        one.madeUp = sound.concealed();
        one.events.sounding();
      }
    }

    // The sounding may have held or let go of the line.
    if (line !== one || one.held || one.over) return;

    const whole = one.ended !== undefined && one.heard + FRAME_TICKS >= ((one.ended - one.began) | 0);

    if (whole) return finish(one);
    // Told whole or not, what was not heard is still to be said.
    if (deps.now() - one.movedAt >= STALL_MS) fallBack(one);
  };
  const ask = (one: Line): void => {
    Object.assign(one, { n: ++asked, began: undefined, ended: undefined, heard: -1, held: false, sounded: false, seen: null });
    // Shut while the browser may still play the end of the line stopped before this one.
    deps.quiet(true);
    roadIs("udp");
    say!({ type: "line", briefingId: one.briefingId, from: one.from, n: one.n });
    unwatch = deps.every(LOOK_MS, look);
  };
  const stop = (): void => {
    pieces.stop();

    if (line === null || line.over) return;

    tellConcealed(line, sound, secondOf(line));
    line.from = secondOf(line);
    line.over = true;
    cut();
  };

  return {
    play(url, events, briefingId) {
      stop();
      line = null;

      if (briefingId === undefined || say === null || !sound?.up) return pieces.play(url, events);

      line = { url, events, briefingId, from: 0, n: 0, heard: -1, movedAt: 0, sounded: false, held: false, over: false, told: false };
      ask(line);
    },
    hush() {
      if (line === null) return pieces.hush();
      if (line.held || line.over) return;

      tellConcealed(line, sound, secondOf(line));
      line.from = secondOf(line);
      line.held = true;
      cut();
    },
    resume() {
      if (line === null) return pieces.resume();
      if (!line.held) return;
      if (say !== null && sound?.up) return ask(line);

      fallBack(line);
    },
    stop,
    heardSeconds: () => (line === null ? pieces.heardSeconds() : secondOf(line)),
    lineSeconds: () => (line === null ? pieces.lineSeconds() : (line.length ?? null)),
    madeSeconds: () => (line === null ? pieces.madeSeconds() : (line.length ?? secondOf(line))),
    close() {
      stop();
      sound?.close();
      sound = null;
      pieces.close();
    },
    start(stun, socket, told) {
      say = socket;
      tell = told;
      sound ??= deps.connect(
        (word) => say?.({ type: "udp", ...word }),
        (up) => roadIs(up ? "udp" : "websocket")
      );
      sound.start(stun);
    },
    told(event) {
      if (event.type === "udp") {
        if (event.udp !== "ready") sound?.told(event);

        return;
      }

      // A request given up may still be told of.
      if (line === null || line.over || line.held || event.n !== line.n) return;
      if (event.lost) return fallBack(line);

      if (event.began !== undefined) {
        line.began = event.began;
        line.movedAt = deps.now();
      }

      if (event.ended === undefined) return;

      line.ended = event.ended;
      line.length = line.began === undefined ? line.from : line.from + ((event.ended - line.began) | 0) / CLOCK_RATE;
      // With nothing left to send, no beginning is told.
      if (line.began === undefined) finish(line);
    },
    broke() {
      say = null;

      if (line !== null && !line.over && !line.held) fallBack(line);

      sound?.close();
      sound = null;
      roadIs("websocket");
    }
  };
}
