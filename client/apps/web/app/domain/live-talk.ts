import { withoutMark } from "#shared/text-marks";

import { LiveLink } from "./live-link";
import { LIVE_WAITS, MicFeed, PER_MS } from "./live-sound";
import { Pace } from "./live-subtitles";
import { WaitingSounds } from "./live-waiting";

import type { LinkDeps, TalkSocket } from "./live-link";
import type { TalkWaits } from "./live-sound";
import type { SpokenPlace, SpokenSound } from "./live-subtitles";
import type { WaitingPlayer } from "./live-waiting";
import type { LivePlace, LiveSocketEvent, LiveSocketWord, SoundRoad, LiveStages, LiveTalkLine, LiveVoice, LiveVoicePhase, VoiceFault } from "#shared/live-talk";
import type { Translate } from "#shared/wording";
import type { BotEvent, ExactMessageId, VoiceBriefing } from "#shared/types";

// A live talk in the browser (docs/web.md, 「Live talk」): what is said goes as it is said, what the agent speaks is
// played as it is made, and neither waits for the other. The microphone, the socket and the speaker are handed in.

export type LiveState = "off" | "listening" | "thinking" | "speaking";

// How long the engine is waited for to hear the voice the browser heard begin, and how long a closing talk waits for
// its last part.
export const LIVE_PART_MS = 4_000;
export const LIVE_CLOSING_MS = 10_000;
// How long a line told as made is awaited: the console's relay of the voice engine can miss the word that it ended.
export const LIVE_MADE_MS = 30_000;
// When the lines missed while the socket was broken are read once more, for those still being made at the first read.
export const LIVE_MISSED_AGAIN_MS = 10_000;
// Sent past the patience as the talk closes, so that the engine surely reaches it.
const PAST_PATIENCE_MS = 1_000;
// A sound that stood this long before the talk began, by clocks that may differ, is none of this talk's.
export const SINCE_MARGIN_MS = 60_000;

// The voice engine's codes for a chosen speech service, each with the pack's key saying why and what to do.
const SERVICE_REASONS: Readonly<Record<string, string>> = {
  "service-gone": "room.error.live_service.gone",
  "service-not-allowed": "room.error.live_service.not_allowed",
  "service-key-refused": "room.error.live_service.key_refused",
  "service-over-limit": "room.error.live_service.over_limit",
  "service-refused": "room.error.live_service.refused",
  "service-slow": "room.error.live_service.slow",
  "service-unreachable": "room.error.live_service.unreachable",
  "service-bad-answer": "room.error.live_service.bad_answer",
  "access-unchecked": "room.error.live_service.unchecked"
};

/** What a failed talk says of a chosen service's reason, naming the side that failed; null for any other. */
export function serviceFailureText(t: Translate, what: TalkFailure, reason: string | undefined): string | null {
  const key = reason !== undefined && Object.hasOwn(SERVICE_REASONS, reason) ? SERVICE_REASONS[reason] : undefined;

  if (key === undefined) return null;

  return t(key, { side: t(what === "voice" ? "room.error.live_service.voice" : "room.error.live_service.hearing") });
}

// The codes for why a line was not said aloud, the voice engine's and the receiver's, each with the pack's key saying so.
const VOICE_REASONS: Readonly<Record<string, string>> = {
  "bad-request": "room.error.live_voice.unreadable",
  "unconverted-run": "room.error.live_voice.unreadable",
  "unknown-emotion": "room.error.live_voice.unreadable",
  "spoken-needed": "room.error.live_voice.unreadable",
  "not-found": "room.error.live_voice.unusable",
  "retired-voice": "room.error.live_voice.unusable",
  "unspoken-language": "room.error.live_voice.unusable",
  unreachable: "room.error.live_voice.unreachable",
  failed: "room.error.live_voice.unmade",
  "speaking-failed": "room.error.live_voice.unmade",
  "speech-slow": "room.error.live_voice.unmade",
  undecided: "room.error.live_voice.unmade"
};

/** What is said of a line that was not heard: a chosen service's reason, the engine's own, or only that it was not. */
export function voiceFailureText(t: Translate, reason: string | undefined): string {
  const key = reason !== undefined && Object.hasOwn(VOICE_REASONS, reason) ? VOICE_REASONS[reason]! : "room.error.live_voice_failed";

  return serviceFailureText(t, "voice", reason) ?? t(key);
}

/** What tells what is said: the microphone and the voice detector on it. */
export interface TalkEars {
  // While the agent's sound is heard, what counts as a voice beginning asks for more, so that sound does not cut itself.
  speaking: (on: boolean) => void;
  // Sounding on a loudspeaker, where the agent's voice is not told apart from one over it.
  loudspeaker: boolean;
  close: () => void;
}

export interface EarHandlers {
  // Each piece of the microphone's sound, 16 kHz mono, whether a voice sounds in it, and whether one is sure enough
  // to begin with.
  frame: (samples: Int16Array, voiced: boolean, sure: boolean) => void;
  // A voice that is surely speech has begun.
  started: () => void;
  failed: (error: unknown) => void;
  // A microphone that gave sound gives none for now, or gives it again.
  stalled: (on: boolean) => void;
}

export interface SoundEvents {
  sounding: () => void;
  ended: () => void;
  failed: (error: unknown) => void;
  // The sound ran out and more of it came, where the speaker can tell.
  dry?: () => void;
}

/** Plays one spoken line at a time, from the first of its sound that stands. */
export interface TalkSpeaker {
  // `place` answers the second of the line to be heard now, for one that follows another's sounding.
  // `briefingId` names the line where it may be had by another road than `url`.
  play: (url: string, events: SoundEvents, place?: () => number, briefingId?: number) => void;
  // Holds the line where it stands, and lets it go on from there.
  hush: () => void;
  resume: () => void;
  stop: () => void;
  // How much of the line has been heard.
  heardSeconds: () => number;
  // The line's whole length; null until all of its sound has come, and where it broke off.
  lineSeconds: () => number | null;
  // How much of the line's sound has come.
  madeSeconds: () => number;
  close: () => void;
}

/** The part of a talk's speaker that has its lines over UDP (docs/web.md, 「Sound over UDP」). */
export interface TalkUdp {
  // The talk's socket stands and the road does: `say` is the socket's, for as long as it stands.
  start: (stun: readonly string[], say: (word: LiveSocketWord) => void, road: (road: SoundRoad) => void) => void;
  told: (event: Extract<LiveSocketEvent, { type: "udp" | "line" }>) => void;
  // The socket broke, and with it what was asked over it.
  broke: () => void;
}

export interface LineFollower {
  // How a line stands on the device sounding it, and where it was heard there as that was told.
  heard: (briefingId: number, phase: LiveVoicePhase, place?: LivePlace) => void;
  // This device sounds the line itself, so another's sounding of it is followed no more.
  own: (briefingId: number) => void;
  stop: (briefingIds: readonly number[]) => void;
}

/** Follows a line another device of the account sounds, on a speaker that is not heard here, by the console server's
 * clock `now`. A line that cannot be followed moves nothing but the spectrum, so nothing is said of it. */
export function lineFollower(speaker: Pick<TalkSpeaker, "play" | "hush" | "resume" | "stop">, soundUrl: (briefingId: number) => string, now: () => number): LineFollower {
  // `stood` is the second a held line stands at.
  let following: { id: number; place: LivePlace; stood: number | null } | null = null;
  // The lines never to be followed: a late word of one must not start it again.
  const left = new Set<number>();
  const secondOf = ({ second, at }: LivePlace): number => second + (now() - at) / 1000;
  // A line played to its end is let go, or a later resume would start it over.
  const stop = (): void => {
    following = null;
    speaker.stop();
  };
  const leave = (briefingIds: readonly number[]): void => {
    for (const id of briefingIds) left.add(id);

    if (following !== null && left.has(following.id)) stop();
  };

  return {
    heard(briefingId, phase, place) {
      if (left.has(briefingId)) return;

      if (phase !== "playing") {
        if (briefingId !== following?.id) return;
        if (phase === "ended") return stop();

        following.stood ??= secondOf(following.place);
        speaker.hush();
      } else if (briefingId === following?.id) {
        if (place) following.place = place;
        else if (following.stood !== null) following.place = { second: following.stood, at: now() };

        following.stood = null;
        speaker.resume();
      } else {
        const line = { id: briefingId, place: place ?? { second: 0, at: now() }, stood: null };

        following = line;
        speaker.play(soundUrl(briefingId), { sounding: () => {}, ended: stop, failed: () => {} }, () => secondOf(line.place));
      }
    },
    own: (briefingId) => leave([briefingId]),
    stop: leave
  };
}

/** What the voice chips ask of the console's server. */
export interface TalkRoad {
  // A message of the room said aloud; null where it is another agent's.
  speech: (messageId: ExactMessageId, signal: AbortSignal) => Promise<AsyncIterable<LiveTalkLine> | null>;
}

/** Where a piece landed on the output's clock, in seconds. */
export interface PlacedSound {
  at: number;
  seconds: number;
}

export interface TalkPlayer {
  // A piece of a sentence's sound, played after what stands before it.
  play: (sound: Uint8Array) => PlacedSound;
  drained: () => Promise<void>;
  close: () => void;
}

/** A room's message, as far as a talk needs it. */
export interface SaidMessage {
  messageId: ExactMessageId | null;
  text: string;
  literal?: boolean;
  deletedAt?: number | null;
}

/** The last words of each side of a talk, as a screen shows them. */
export interface Captions {
  person: string;
  agent: string;
  // The line `agent` is said in, and where its sound has come to.
  agentLine?: SpokenSound & { key: string };
  // The number of the voice the person's words are said in.
  voice?: number;
  // The message the person's words are kept as; none while they are being said.
  messageId?: ExactMessageId;
}

/** Who spoke in this talk: each voice by its number, and the voice of each message a part left. */
export interface TalkVoices {
  voices: ReadonlyMap<number, LiveVoice>;
  lines: ReadonlyMap<ExactMessageId, number>;
}

export type TalkFailure = "open" | "turn" | "voice" | "mic";

export type SpeechPhase = Extract<BotEvent, { type: "voice-briefing" }>["phase"];

export interface TalkDeps {
  // Called as the button is pressed, so that the microphone and the sound are asked for in that press.
  open: (handlers: EarHandlers) => Promise<{ ears: TalkEars; speaker: TalkSpeaker; udp?: TalkUdp; waiting?: WaitingPlayer }>;
  // A new socket of the talk switched on at `since`.
  socket: (since: number, at: number, leaving: boolean) => TalkSocket;
  soundUrl: (briefingId: number) => string;
  // The room's latest spoken lines as they stand, each as the event that would have told of it.
  lines: () => Promise<readonly BotEvent[]>;
  // A line begins to sound on this device.
  sounding?: (briefingId: number) => void;
  waits: () => TalkWaits | undefined;
  now: () => number;
  // Runs once after a while; answers how to call that off.
  after: (ms: number, run: () => void) => () => void;
  every: LinkDeps["every"];
  page: LinkDeps["page"];
  // Whether what is said is not getting through, from the microphone or on the way to the server.
  uneven: (on: boolean) => void;
  // Which way the agent's voice now comes.
  road: (road: SoundRoad) => void;
  // A number from 0 up to 1, by which the waiting sounds are picked and spaced.
  random: () => number;
  changed: (state: LiveState) => void;
  timed: (times: LiveTimes) => void;
  caption: (captions: Captions) => void;
  voiced?: (voices: TalkVoices) => void;
  // `reason` is the voice engine's code where a chosen speech service failed.
  failed: (what: TalkFailure, error: unknown, reason?: string) => void;
}

/** The stages of the answer last heard, and the words it answered. */
export type LiveTimes = LiveStages & { messageId: ExactMessageId | null };

// One spoken line of the agent's, waiting or playing.
interface Line {
  id: number;
  // When it was told of.
  at: number;
  sounded: boolean;
  readonly faults: Set<VoiceFault>;
  // The words last kept when it was told of.
  answers: ExactMessageId | null;
  // Where its sound stood as it was let go.
  left?: SpokenPlace;
}

// A line that began to sound at `at`, its first sound held `playMs` before it, which the server is yet to be told.
interface Sounding {
  at: number;
  playMs: number;
  answers: ExactMessageId | null;
}

// What an open talk holds.
interface Open {
  ears: TalkEars;
  speaker: TalkSpeaker;
  udp?: TalkUdp;
  link: LiveLink;
  feed: MicFeed;
  waiting: WaitingSounds;
  since: number;
}

export class LiveTalk {
  state: LiveState = "off";
  private on: Open | null = null;
  private opening = false;
  // What was told of lines while the talk opened, in order, heard once it has.
  private early: (() => void)[] = [];
  // Something is being said that the engine has not told the end of, over which nothing is spoken.
  private holding = false;
  private hushed = false;
  // The engine hears a part being said.
  private hearing = false;
  // The engine hears a device's voice.
  private background = false;
  private stalled = false;
  private unreached = false;
  private uneven = false;
  // The socket broke, and what was told meanwhile is still to be read.
  private missed = false;
  // Calls off the wait for the engine to hear the voice the browser heard begin.
  private unheard: (() => void) | null = null;
  // Words were told as spoken over the line, and no part has taken them yet.
  private overTold = false;
  private voicedAt = -Infinity;
  private line: Line | null = null;
  private pace = new Pace();
  // The pause left between two lines of the agent's that would touch, as the talk's socket tells it.
  private betweenLinesMs = 0;
  // When the agent's last line stopped sounding, with nothing kept of the other side since.
  private lineEndedAt: number | null = null;
  private calledOffPause: (() => void) | null = null;
  private queued: Line[] = [];
  // The receiver says a round of the room is thinking of an answer; the room's fact, kept while the talk is off.
  private thought = false;
  private unable = false;
  // The briefings told as made that are yet to sound, each with what calls off its wait.
  private readonly coming = new Map<number, () => void>();
  private readonly told = new Set<number>();
  // The room's message each spoken line stands under, as far as it has been named.
  private readonly named = new Map<number, ExactMessageId>();
  private said: SaidMessage[] = [];
  private captions: Captions = { person: "", agent: "" };
  // The person's words of the last part kept, shown again where what came after was nothing.
  private kept: Pick<Captions, "person" | "voice" | "messageId"> = { person: "" };
  private readonly voices = new Map<number, LiveVoice>();
  private readonly lines = new Map<ExactMessageId, number>();
  // The voice numbers a part told as settled.
  private readonly settledVoices = new Set<number>();
  // The message the last part was kept as.
  private part: ExactMessageId | null = null;
  // The lines taken back or deleted, by their messages.
  private readonly gone = new Set<ExactMessageId>();
  // The lines held unsounded until the agent decides on them: by message those in the room, which every part lists
  // anew, and by briefing those not in it yet, which no part lists.
  private heldMessages = new Set<ExactMessageId>();
  private readonly heldDrafts = new Set<number>();
  // The messages whose sound was told as not made, so a line of theirs breaking off is not told of again.
  private readonly silent = new Set<ExactMessageId>();
  private readonly unreported = new Map<number, Sounding>();
  // A line's faults the server is yet to be told, its message not named.
  private readonly untoldFaults = new Map<number, VoiceFault[]>();
  // What each line told as sounded answered, until the server tells its stages.
  private readonly awaiting = new Map<ExactMessageId, ExactMessageId | null>();
  // `heard` once the engine was hearing a part of what the closing talk said.
  private closing: { link: LiveLink; heard: boolean; calledOff: () => void } | null = null;
  // Moves as the talk is turned off, so that what was under way for it is dropped.
  private run = 0;

  constructor(private readonly deps: TalkDeps) {}

  async start(): Promise<void> {
    if (this.state !== "off" || this.opening) return;

    const run = ++this.run;
    const since = this.deps.now();

    this.opening = true;

    try {
      const opened = await this.deps.open({
        frame: (samples, voiced) => {
          if (run !== this.run || this.on === null) return;
          if (voiced) this.voicedAt = this.deps.now();

          this.on.feed.frame(samples);
        },
        started: () => {
          if (run === this.run) this.started();
        },
        failed: (error) => {
          if (run !== this.run) return;

          this.stop();
          this.deps.failed("mic", error);
        },
        stalled: (on) => {
          if (run !== this.run) return;

          this.stalled = on;
          this.tellUneven();
        }
      });

      if (run !== this.run) {
        opened.ears.close();
        opened.speaker.close();

        return;
      }

      const link = new LiveLink({
        socket: (at, leaving) => this.deps.socket(since, at, leaving),
        after: this.deps.after,
        every: this.deps.every,
        now: this.deps.now,
        page: this.deps.page,
        event: (event) => this.event(link, event),
        uneven: (on) => {
          if (run !== this.run) return;

          this.unreached = on;
          this.tellUneven();
        },
        broke: () => {
          if (run !== this.run) return;

          this.missed = true;
          this.on?.udp?.broke();
          this.deafened();
        },
        lost: (code) => {
          if (run !== this.run) return this.closed(link);

          this.stop();
          this.deps.failed("turn", code ?? "lost", code);
        }
      });
      const feed = new MicFeed((samples) => link.sound(samples));

      const waiting = new WaitingSounds({ player: opened.waiting, feed, ears: opened.ears, after: this.deps.after, random: this.deps.random });

      this.on = { ears: opened.ears, speaker: opened.speaker, udp: opened.udp, link, feed, waiting, since };

      for (const told of this.early.splice(0)) told();

      this.show();
    } catch (error) {
      if (run !== this.run) return;

      this.early = [];
      this.deps.failed("open", error);
    } finally {
      if (run === this.run) this.opening = false;
    }
  }

  stop(): void {
    const on = this.on;

    this.run++;
    this.opening = false;
    this.early = [];
    this.on = null;

    if (on !== null) {
      const patienceMs = (this.deps.waits() ?? LIVE_WAITS).patienceMs;
      const waiting = this.hearing || this.holding || this.deps.now() - this.voicedAt < patienceMs;

      on.waiting.end();
      on.ears.close();
      on.speaker.close();
      on.feed.quiet();

      // What was just said is still being cut into its part, which only an open socket keeps.
      if (waiting) {
        this.closed(this.closing?.link);
        // A voice just heard may be a part the engine has not opened yet, whose end alone closes the talk.
        this.closing = { link: on.link, heard: this.hearing && !this.sounding(), calledOff: this.deps.after(LIVE_CLOSING_MS, () => this.closed(on.link)) };
        on.link.leave();
        on.link.sound(new Int16Array((patienceMs + PAST_PATIENCE_MS) * PER_MS));
      } else {
        on.link.close();
      }
    }

    this.unheard?.();
    this.unheard = null;
    this.hearing = false;
    this.background = false;
    this.stalled = false;
    this.unreached = false;
    this.tellUneven();
    // The speaker just closed tells of no road, and the next one starts on the websocket without saying so.
    if (on !== null) this.deps.road("websocket");
    this.missed = false;
    this.overTold = false;
    this.voicedAt = -Infinity;
    this.holding = false;
    this.hushed = false;
    this.line = null;
    this.lineEndedAt = null;
    this.calledOffPause?.();
    this.calledOffPause = null;
    this.pace = new Pace();
    this.queued = [];
    this.forget(() => true);
    this.named.clear();
    this.part = null;
    this.gone.clear();
    this.heldMessages.clear();
    this.heldDrafts.clear();
    this.silent.clear();
    this.unreported.clear();
    this.untoldFaults.clear();
    this.awaiting.clear();
    this.kept = { person: "" };
    this.voices.clear();
    this.lines.clear();
    this.settledVoices.clear();
    this.tellVoices();
    this.caption({ person: "", agent: "" });
    this.move("off");
  }

  /** The room's messages as they stand, among which the words of a spoken line are. */
  heard(messages: SaidMessage[]): void {
    this.said = messages;
    this.withdraw(messages.flatMap((one) => (one.messageId !== null && one.deletedAt != null ? [one.messageId] : [])));
    this.showSpoken();
    this.show();
  }

  /** Whether the receiver says the talk cannot answer now, which no waiting sound is made over. */
  cannotAnswer(on: boolean): void {
    this.unable = on;
    this.show();
  }

  /** Whether the receiver says an answer to the room's words is being thought of. */
  thinks(on: boolean): void {
    this.thought = on;
    this.show();
  }

  /** The console's stream broke: nothing tells any more what is being thought of or made. */
  lost(): void {
    this.thought = false;
    this.unable = false;
    this.on?.waiting.end();
    this.forget(() => true);
    this.show();
  }

  /** The voice engine stopped these briefings: those not heard yet are not played. */
  stopped(briefingIds: readonly number[]): void {
    for (const id of briefingIds) this.told.add(id);

    this.discard((line) => !line.sounded && briefingIds.includes(line.id));
    this.show();
  }

  /** Words of this room's were not said aloud (`speech-unsaid`): a line of that message not heard yet is let go. */
  unsaid(messageId: ExactMessageId | null, code: string): void {
    if (this.on === null) return this.keep(() => this.unsaid(messageId, code));

    this.deps.failed("voice", code, code);

    if (messageId === null) return;

    this.silent.add(messageId);
    this.discard((line) => !line.sounded && this.named.get(line.id) === messageId);
    this.show();
  }

  /** A spoken line of this room's is held unsounded, or held no more (`speech-held`); one already sounding goes on. */
  speechHeld(briefingId: number, messageId: ExactMessageId | null, held: boolean): void {
    if (this.on === null) return this.keep(() => this.speechHeld(briefingId, messageId, held));
    if (messageId !== null) this.named.set(briefingId, messageId);

    this.hold(() => {
      if (held) {
        if (messageId === null) this.heldDrafts.add(briefingId);
        else this.heldMessages.add(messageId);

        return;
      }

      const named = this.named.get(briefingId);

      this.heldDrafts.delete(briefingId);
      if (named !== undefined) this.heldMessages.delete(named);
    });
  }

  /** What the voice engine told of one of this room's briefings. */
  speech(phase: SpeechPhase, voice: VoiceBriefing): void {
    const on = this.on;

    if (voice.kind !== "speech" || !voice.plays) return;
    if (on === null) return this.keep(() => this.speech(phase, voice));

    if (phase === "sounding" || phase === "ended") this.forget((id) => id === voice.id);
    else if (phase === "created" && voice.state === "waiting" && !this.told.has(voice.id)) this.awaitMade(voice.id);

    if (voice.messageId !== null) {
      this.named.set(voice.id, voice.messageId);
      this.report(voice.id);
      this.hold();
      this.discard(this.taken);
      this.showSpoken();
    }

    if (voice.state === "stopped") return this.stopped([voice.id]);

    const stands = phase === "sounding" || (phase === "ended" && voice.state === "done" && (voice.soundAt ?? 0) >= on.since - SINCE_MARGIN_MS);

    if (!stands || this.told.has(voice.id)) return this.show();

    this.told.add(voice.id);
    this.queued.push({ id: voice.id, at: this.deps.now(), sounded: false, faults: new Set(), answers: this.part });
    this.discard(this.taken);
    this.next();
    this.show();
  }

  private keep(told: () => void): void {
    if (this.opening) this.early.push(told);
  }

  private withdraw(messageIds: readonly ExactMessageId[]): void {
    for (const messageId of messageIds) this.gone.add(messageId);

    this.discard(this.taken);
  }

  private awaitMade(briefingId: number): void {
    this.forget((id) => id === briefingId);
    this.coming.set(briefingId, this.deps.after(LIVE_MADE_MS, () => {
      this.coming.delete(briefingId);
      this.show();
    }));
  }

  private forget(goes: (briefingId: number) => boolean): void {
    for (const [id, calledOff] of this.coming) {
      if (!goes(id)) continue;

      calledOff();
      this.coming.delete(id);
    }
  }

  private readonly taken = (line: Pick<Line, "id">): boolean => {
    const messageId = this.named.get(line.id);

    return messageId !== undefined && this.gone.has(messageId);
  };

  private readonly isHeld = (line: Line): boolean => {
    const messageId = this.named.get(line.id);

    return this.heldDrafts.has(line.id) || (messageId !== undefined && this.heldMessages.has(messageId));
  };

  // Applies what is now known of the held lines: one still loading goes back to wait first in turn, and one let go
  // answers the words that held it.
  private hold(change?: () => void): void {
    const on = this.on;

    if (on === null) return;

    const waited = this.queued.filter(this.isHeld);

    change?.();

    for (const line of waited) if (!this.isHeld(line)) line.answers = this.part;

    if (this.line !== null && !this.line.sounded && this.isHeld(this.line)) {
      on.speaker.stop();
      // A copy, so that nothing still told of the stopped loading is taken for the next one's.
      this.queued.unshift({ ...this.line });
      this.line = null;
      this.hushed = false;
      this.show();
    }

    this.next();
  }

  // Lets the lines go, the one sounding or held and those yet to sound among them.
  private discard(goes: (line: Pick<Line, "id" | "sounded">) => boolean): void {
    const on = this.on;

    if (on === null) return;

    this.queued = this.queued.filter((line) => !goes(line));

    this.forget((id) => goes({ id, sounded: false }));

    if (this.line === null || !goes(this.line)) return;
    if (this.line.sounded) this.lineEndedAt = this.deps.now();

    this.letGo(on, this.line, "cut");
    on.speaker.stop();
    this.line = null;
    this.hushed = false;
    this.next();
  }

  private started(): void {
    const on = this.on;

    if (on === null) return;

    // The voice may be the device's, so only the engine hearing a person stops anything.
    if (this.background) return;

    on.feed.pass();
    this.holding = true;

    if (!this.hearing) this.awaitHearing();
    this.hushLine(on);
    this.show();
  }

  private hushLine(on: Open): void {
    if (this.line === null || this.hushed) return;

    this.hushed = true;
    on.speaker.hush();
    this.over(on);
  }

  private hearBackground(on: Open, heard: boolean): void {
    this.background = heard;
    // The detector tells of no voice begun while a device's goes on, so the engine hears the microphone under all the
    // agent sounds, but on a loudspeaker, where it would hear the agent.
    on.feed.open(heard && !on.ears.loudspeaker);

    // What was stopped for a voice the engine hears no person in was the device's.
    if (heard && this.holding && !this.hearing) this.settleNow();
  }

  private settleNow(): void {
    this.unheard?.();
    this.unheard = null;
    this.settle();
  }

  // A voice the engine does not hear in time was no speech.
  private awaitHearing(): void {
    this.unheard?.();
    this.unheard = this.deps.after(LIVE_PART_MS, () => {
      this.unheard = null;
      this.settle();
    });
  }

  // A new socket hears from the start, and tells nothing of the parts the broken one heard.
  private deafened(): void {
    this.hearing = false;
    if (this.on !== null) this.hearBackground(this.on, false);

    if (this.holding) this.awaitHearing();
  }

  // Tells the server what of the agent's voice is being spoken over.
  private over({ link, speaker }: Open): void {
    if (this.line === null || !this.line.sounded) return;

    const messageId = this.named.get(this.line.id);

    this.overTold = true;
    link.word({ type: "over" });

    if (messageId !== undefined) link.word({ type: "cut", messageId, seconds: Math.round(speaker.heardSeconds() * 10) / 10 });
  }

  private roadIs(link: LiveLink, road: SoundRoad): void {
    if (this.on?.link !== link) return;

    link.wordNow({ type: "road", road });
    this.deps.road(road);
  }

  private event(link: LiveLink, event: LiveSocketEvent): void {
    const on = this.on;

    if (on === null || on.link !== link) return this.closingEvent(link, event);

    if (event.type === "ready") {
      this.betweenLinesMs = event.betweenLinesMs;
      if (event.stun) on.udp?.start(event.stun, (word) => link.wordNow(word), (road) => this.roadIs(link, road));

      if (this.missed) {
        const run = this.run;

        this.missed = false;
        void this.takeUp(run);
        this.deps.after(LIVE_MISSED_AGAIN_MS, () => void this.takeUp(run));
      }
    } else if (event.type === "udp" || event.type === "line") {
      on.udp?.told(event);
    } else if (event.type === "speaking") {
      this.hearing = event.on;

      if (event.on) {
        this.holding = true;
        this.unheard?.();
        this.unheard = null;
        if (this.background) this.hushLine(on);
        this.show();
      } else if (this.background) {
        // The device keeps the browser hearing a voice, which says nothing of a person's.
        this.settleNow();
      } else if (this.unheard === null) {
        // A voice still awaited, or sounding now, is not the one whose end this tells.
        if (this.sounding()) this.awaitHearing();
        else this.settle();
      }
    } else if (event.type === "background") {
      this.hearBackground(on, event.on);
    } else if (event.type === "partial") {
      this.meet(event.voice);

      if (event.text !== "") this.captionPerson({ person: event.text, voice: event.voice?.number });
    } else if (event.type === "part") {
      this.meetPart(event.voice, event.messageId);
      this.hold(() => (this.heldMessages = new Set(event.held)));
      this.answered(on, event);
    } else if (event.type === "stages") {
      const answers = this.awaiting.get(event.messageId);

      if (answers !== undefined) this.deps.timed({ ...event.stages, messageId: answers });
    } else if (event.type === "failed") {
      // A talk whose pauses cannot be judged still cuts its parts at the patience.
      if (event.code === "turn-unjudged") return;

      // A socket about to close says why once it is given up.
      if (event.to !== undefined || event.reason !== undefined) this.deps.failed("turn", event.code, event.reason);
    }
  }

  // The lines made while the socket was broken, which no event tells again.
  private async takeUp(run: number): Promise<void> {
    if (run !== this.run) return;

    try {
      const lines = await this.deps.lines();

      if (run !== this.run) return;

      for (const line of lines) if (line.type === "voice-briefing") this.speech(line.phase, line.voice);
    } catch (error) {
      console.warn("live talk: the lines missed were not read:", error);
    }
  }

  private closingEvent(link: LiveLink, event: LiveSocketEvent): void {
    const closing = this.closing;

    if (closing?.link !== link || event.type !== "speaking") return;

    if (event.on) closing.heard = true;
    else if (closing.heard) this.closed(link);
  }

  // A voice the browser hears now, or heard within the pause the engine judges a part by.
  private sounding(): boolean {
    return this.deps.now() - this.voicedAt < (this.deps.waits() ?? LIVE_WAITS).silenceMs;
  }

  // What a part tells of its voice. Parts come in order, unlike the guesses made of the words so far.
  private meetPart(voice: LiveVoice | null, messageId: ExactMessageId | null): void {
    if (voice === null) return;

    // Nothing a part settled comes undone, so this number was given again: the engine started over.
    if (!voice.settled && this.settledVoices.delete(voice.number)) {
      this.voices.delete(voice.number);

      for (const [line, number] of this.lines) if (number === voice.number) this.lines.delete(line);
    }

    if (voice.settled) this.settledVoices.add(voice.number);
    if (messageId !== null) this.lines.set(messageId, voice.number);

    this.meet(voice);
  }

  // What is now told of a voice; a name once told stays.
  private meet(voice: LiveVoice | null): void {
    if (voice === null) return;

    const before = this.voices.get(voice.number);
    const speaker = voice.speaker ?? before?.speaker ?? null;

    this.voices.set(voice.number, { number: voice.number, speaker, unknown: speaker === null ? (voice.unknown ?? before?.unknown ?? null) : null, settled: voice.settled });
    this.tellVoices();
  }

  private tellVoices(): void {
    this.deps.voiced?.({ voices: new Map(this.voices), lines: new Map(this.lines) });
  }

  // A part was told. The engine tells that nothing more is being said only after it.
  private answered(on: Open, event: Extract<LiveSocketEvent, { type: "part" }>): void {
    const kept = event.messageId !== null;

    if (event.messageId !== null) {
      this.kept = { person: event.text, voice: event.voice?.number, messageId: event.messageId };
      this.part = event.messageId;
    }

    this.captionPerson(this.kept);
    this.overTold = false;

    // What answers these words follows them, not the agent's last line.
    if (kept) this.lineEndedAt = null;

    // A line not heard yet is not one that was spoken over: it waits for the quiet.
    if (kept && this.hushed && this.line?.sounded === true) {
      // Spoken over in words: the rest of that line is let go.
      this.hushed = false;
      this.letGo(on, this.line, "cut");
      this.line = null;
      on.speaker.stop();
    } else if (this.hushed && this.holding) {
      // The part took what was said of the line, which the words still being said are over too.
      this.over(on);
    }

    this.goOn(on);
  }

  // Nothing more is being said.
  private settle(): void {
    const on = this.on;

    if (on === null) return;

    this.holding = false;

    // Words told as over the line that no part took would mark a later one.
    if (this.overTold) on.link.word({ type: "uncut" });

    this.overTold = false;
    this.captionPerson(this.kept);
    this.goOn(on);
  }

  private goOn(on: Open): void {
    if (!this.holding) {
      if (this.hushed) {
        this.hushed = false;
        on.speaker.resume();
      } else {
        this.next();
      }
    }

    this.show();
  }

  private next(): void {
    const on = this.on;

    this.calledOffPause?.();
    this.calledOffPause = null;

    if (on === null || this.holding || this.line !== null) return;

    const turn = this.queued.findIndex((waiting) => !this.isHeld(waiting));

    if (turn < 0) return;

    const pause = this.lineEndedAt === null ? 0 : this.lineEndedAt + this.betweenLinesMs - this.deps.now();

    // The line stays queued, so words begun in the pause find it unsounded.
    if (pause > 0) {
      this.calledOffPause = this.deps.after(pause, () => this.next());

      return;
    }

    const line = this.queued.splice(turn, 1)[0]!;

    const run = this.run;
    const done = (ending: "whole" | "cut"): void => {
      if (run !== this.run || this.line !== line) return;
      if (line.sounded) this.lineEndedAt = this.deps.now();

      this.letGo(on, line, ending);
      this.line = null;
      this.next();
      this.show();
    };

    this.line = line;
    // The line does not wait for it to fade.
    on.waiting.cut();
    on.speaker.play(this.deps.soundUrl(line.id), {
      sounding: () => {
        if (run !== this.run || this.line !== line || this.hushed) return;

        if (!line.sounded) {
          line.sounded = true;
          this.deps.sounding?.(line.id);
          this.showSpoken();
          const now = this.deps.now();

          this.unreported.set(line.id, { at: now, playMs: now - line.at, answers: line.answers });
          this.report(line.id);
        }

        this.show();
      },
      ended: () => done("whole"),
      dry: () => {
        if (run === this.run && this.line === line && !this.hushed) this.fault(line, "dry");
      },
      failed: (error) => {
        const messageId = this.named.get(line.id);

        if (run === this.run && this.line === line && (messageId === undefined || !this.silent.has(messageId))) {
          this.deps.failed("voice", error);
          this.fault(line, "broken");
        }

        done("cut");
      }
    }, undefined, line.id);
  }

  private fault(line: Line, code: VoiceFault): void {
    if (line.faults.has(code)) return;

    line.faults.add(code);
    this.untoldFaults.set(line.id, [...(this.untoldFaults.get(line.id) ?? []), code]);
    this.report(line.id);
  }

  // Told once the line's message is named, however long after it began to sound or failed.
  private report(briefingId: number): void {
    const messageId = this.named.get(briefingId);

    if (this.on === null || messageId === undefined) return;

    const sounding = this.unreported.get(briefingId);

    if (sounding !== undefined) {
      this.unreported.delete(briefingId);
      this.awaiting.set(messageId, sounding.answers);
      this.on.link.word({ type: "sounded", messageId, agoMs: this.deps.now() - sounding.at, playMs: sounding.playMs });
    }

    for (const code of this.untoldFaults.get(briefingId) ?? []) this.on.link.word({ type: "voice-fault", messageId, code });

    this.untoldFaults.delete(briefingId);
  }

  private showSpoken(): void {
    const { on, line } = this;

    if (on === null || line === null || !line.sounded) return;

    const words = this.wordsOf(line);
    const key = String(line.id);

    if (words === this.captions.agent && this.captions.agentLine?.key === key) return;

    const place = (): SpokenPlace => line.left ?? placeOn(on.speaker, "saying");

    this.caption({ ...this.captions, agent: words, agentLine: { key, pace: this.pace.rate, place } });
  }

  private wordsOf(line: Line): string {
    const messageId = this.named.get(line.id);
    const said = messageId === undefined ? undefined : this.said.find((one) => one.messageId === messageId);

    return said === undefined ? "" : withoutMark(said).words;
  }

  // Read while the speaker still holds the line.
  private letGo({ speaker }: Open, line: Line, ending: "whole" | "cut"): void {
    if (!line.sounded) return;

    line.left = placeOn(speaker, ending);

    if (ending === "whole" && line.left.of !== null) this.pace.heard(this.wordsOf(line), line.left.of);
  }

  // The person's side changes; the agent's line stands as it was.
  private captionPerson(person: Pick<Captions, "person" | "voice" | "messageId">): void {
    const { agent, agentLine } = this.captions;

    this.caption({ agent, ...(agentLine && { agentLine }), ...person });
  }

  private closed(link: LiveLink | undefined): void {
    const closing = this.closing;

    if (closing === null || closing.link !== link) return;

    this.closing = null;
    closing.calledOff();
    closing.link.close();
  }

  private caption(captions: Captions): void {
    this.captions = captions;
    this.deps.caption(captions);
  }

  private tellUneven(): void {
    const on = this.stalled || this.unreached;

    if (this.uneven === on) return;

    this.uneven = on;
    this.deps.uneven(on);
  }

  // Which state an open talk is in, by what stands now.
  private show(): void {
    const on = this.on;

    if (on === null) return;

    const due = this.thought || this.line?.sounded === false || this.queued.length > 0 || this.coming.size > 0;
    const state = this.line?.sounded === true && !this.hushed ? "speaking" : !this.holding && due ? "thinking" : "listening";

    // Before the move, which may hold the microphone for a line.
    if (state !== "thinking" || this.unable) on.waiting.end();

    this.move(state);

    // A line on its way will be heard soon enough.
    if (state === "thinking" && !this.unable) on.waiting.think(this.thought && this.line === null && this.queued.length === 0 && this.coming.size === 0);
  }

  private move(state: LiveState): void {
    if (this.state === state) return;

    this.state = state;
    if (state === "speaking") this.on?.feed.hold();
    else this.on?.feed.quiet();

    this.on?.ears.speaking(state === "speaking");
    this.deps.changed(state);
  }
}

const placeOn = (speaker: TalkSpeaker, state: SpokenPlace["state"]): SpokenPlace => ({ seconds: speaker.heardSeconds(), of: speaker.lineSeconds(), made: speaker.madeSeconds(), state });

export function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (one) => one.charCodeAt(0));
}
