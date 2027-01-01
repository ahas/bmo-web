import { keptAudioChoice, playOn, thresholdsOf } from "./audio-devices";
import { DeviceTurns, MicrophoneWatch, SilentMicrophone, SoundShut, SupersededOpen, WATCH_EVERY_MS } from "./live-microphone";
import { outputClock } from "./live-output-clock";
import { LIVE_WAITS } from "./live-sound";
import { heardTime, SPECTRUM_FFT } from "./live-spectrum";
import { PIECE_RATE, pieceSpeaker, wavDecoder } from "./live-talk-pieces";
import { udpSpeaker } from "./live-talk-udp";
import { udpBrowser, udpSound } from "./udp-sound";
import { waitingPlayer } from "./live-waiting";
import { givingWay, onAndroid, phoneDeps, phoneSound } from "./phone-sound";
import { MICROPHONE_SETTINGS } from "#shared/live-talk";

import type { Silence } from "./live-microphone";
import type { OutputClock } from "./live-output-clock";
import type { TalkWaits } from "./live-sound";
import type { SoundTap } from "./live-spectrum";
import type { PieceDecoder, PieceSpeaker } from "./live-talk-pieces";
import type { EarHandlers, TalkEars, TalkPlayer, TalkRoad, TalkSpeaker, TalkUdp } from "./live-talk";
import type { PlayedTrack, UdpSound } from "./udp-sound";
import type { WaitingPlayer } from "./live-waiting";
import type { LiveMicrophone, LiveTalkLine, UdpWord } from "#shared/live-talk";
import type { OggOpusDecoder } from "ogg-opus-decoder";

// The browser's side of a live talk (docs/web.md, 「Live talk」): the microphone with its voice detector, the player
// of what the agent speaks, and the requests to the console's server.

// The voice engine's samples: mono, sixteen bits.
const SOUND_RATE = 24_000;
// Eased, so that a seat turned up or down is not heard as a click.
const LEVEL_EASE_SECONDS = 0.05;
// A device's name is cut here, so that a report stays within what the console's server reads.
const LABEL_CHARS = 120;
// A sound context not running this long after the microphone was granted is not going to.
const RUNNING_MS = 2_000;
// How long after opening the microphone is reported, by when sound has come in if it is going to.
const REPORT_AFTER_MS = 5_000;
// How often the console's server is asked its clock, and how long each answer is waited for.
const CLOCK_ASKS = 3;
const CLOCK_ASK_MS = 2_000;
// The audio lines a seat of a talk of several offers: its microphone's, and one for each further seat heard.
const SEAT_LINES = 8;

// Shared by every room's screen, since leaving one for another hands the microphone over too.
const turns = new DeviceTurns((ms) => new Promise((done) => setTimeout(done, ms)));

/** What the microphone is asked for. */
export function microphoneAsked(input: string | null, echo = true): MediaStreamConstraints {
  const audio: MediaTrackConstraints = { channelCount: 1, echoCancellation: echo, noiseSuppression: false, autoGainControl: false };

  // "ideal": a chosen microphone that is gone leaves the default one rather than failing.
  if (input !== null) audio.deviceId = { ideal: input };

  return { audio };
}

function appliedMicrophone(track: Pick<MediaStreamTrack, "label" | "getSettings">) {
  const applied = track.getSettings();

  return { label: track.label.slice(0, LABEL_CHARS), ...Object.fromEntries(MICROPHONE_SETTINGS.map((name) => [name, applied[name]])) };
}

/** What a screen reads the talk's sound off: the microphone's, and the agent's, sounded here or by another device. */
export interface TalkTaps {
  mic: SoundTap & { analyser: AnalyserNode };
  agent: SoundTap & { analyser: AnalyserNode; heard: () => number };
}

function tapOf(context: AudioContext): TalkTaps["mic"] {
  const analyser = context.createAnalyser();

  analyser.fftSize = SPECTRUM_FFT;

  return { analyser, context };
}

export async function openTalkDevice(handlers: EarHandlers, assets: string, report: (said: LiveMicrophone) => void, waits: TalkWaits = LIVE_WAITS, waitingList?: string, options: { echoCancelled?: boolean } = {}): Promise<{ ears: TalkEars; speaker: TalkSpeaker; udp: TalkUdp; waiting?: WaitingPlayer; taps: TalkTaps; follower: TalkSpeaker; seatOutput: (level: number) => SeatOutput; wakeSound: () => void; seatSound: (say: (word: UdpWord) => void, stood: (up: boolean) => void) => UdpSound }> {
  const turn = turns.take();
  const contexts: AudioContext[] = [];
  const watching = new AbortController();
  let stream: MediaStream | null = null;
  let watched: ReturnType<typeof setInterval> | undefined;
  let reporting: ReturnType<typeof setTimeout> | undefined;
  const watch = new MicrophoneWatch(() => performance.now());
  let speaker = false;
  let askedAt = performance.now();
  let fault: unknown = null;
  // Why the talk could not listen, or why the microphone last stalled.
  let silence: Silence | null = null;
  let stalled = false;
  let pieces: PieceSpeaker | null = null;
  // Sounds nothing here: a line another device sounds is played on it for the spectrum alone.
  let follower: PieceSpeaker | null = null;
  let clock: OutputClock | null = null;
  const tell = (stage: LiveMicrophone["stage"]): void => {
    const track = stream?.getAudioTracks()[0];

    report({
      stage,
      speaker,
      seconds: Math.round((performance.now() - askedAt) / 100) / 10,
      error: fault === null ? null : String(fault),
      ...(track && appliedMicrophone(track)),
      frames: watch.frames,
      peak: watch.peak,
      speech: watch.speech,
      voices: watch.voices,
      silence,
      dry: pieces?.dry ?? 0,
      context: contexts[0]?.state ?? null,
      sounding: contexts[1]?.state ?? null,
      ...(clock?.delay() ?? { outputMs: null, heardMs: null, wireless: null })
    });
  };
  const fail = (error: unknown): void => {
    fault = error;
    handlers.failed(error);
  };
  const lookStalled = (): void => {
    const why = watch.stalled;

    silence = why ?? silence;
    if ((why !== null) === stalled) return;

    stalled = why !== null;
    handlers.stalled(stalled);
  };
  const release = (): void => {
    watching.abort();
    clearInterval(watched);
    clearTimeout(reporting);

    for (const track of stream?.getTracks() ?? []) track.stop();

    follower?.close();
    turn.free(contexts.length === 0 ? null : contexts.splice(0).map((one) => one.close()));
  };
  const contextOf = (): AudioContext => {
    const made = new AudioContext();

    contexts.push(made);

    return made;
  };

  try {
    // Only where a device is still being let go: one opened beside it keeps the phone's mode of the one before.
    if (turn.ready !== null) await turn.ready;

    const chosen = keptAudioChoice();
    const echoCancelled = options.echoCancelled ?? !chosen.speaker;
    const thresholds = thresholdsOf(chosen.sensitivity, !echoCancelled);
    speaker = chosen.speaker;
    askedAt = performance.now();
    // All are asked for before anything else is awaited: a phone allows sound and microphone from a press.
    const context = contextOf();
    // What is spoken sounds in a context of its own, on the output the reader chose.
    // Android fixes which volume keys a context follows as it is made, so there it waits for the microphone's call mode.
    const early = onAndroid() ? null : contextOf();

    const asked = navigator.mediaDevices.getUserMedia(microphoneAsked(chosen.input, echoCancelled));
    wake(context);
    if (early !== null) wake(early);
    stream = await asked;

    if (turn.superseded()) throw new SupersededOpen("a newer talk is opening");

    const sounding = early ?? contextOf();
    wake(context);
    wake(sounding);
    await playOn(sounding, chosen.output);
    await Promise.all([running(context, new SilentMicrophone("the microphone's context did not run")), running(sounding, new SoundShut("the sound's context did not run"))]);

    // The decoder is loaded with the detector, so that the first line does not wait for it.
    const [{ MicVAD }, { OggOpusDecoder }] = await Promise.all([import("@ricky0123/vad-web"), import("ogg-opus-decoder")]);
    const given = stream;
    const detector = await voiceDetector(MicVAD, context, given, assets, thresholds, waits.silenceMs, handlers, watch);

    clock = outputClock(sounding, onAndroid(), navigator.mediaDevices, watching.signal);
    const { heard } = clock;
    const taps: TalkTaps = { mic: tapOf(context), agent: { ...tapOf(sounding), heard } };
    // An answer goes to the output and to the agent's tap, which leads to no output; a waiting sound to the output alone.
    const out = sounding.createGain();
    const waitingOut = sounding.createGain();

    context.createMediaStreamSource(given).connect(taps.mic.analyser);
    out.connect(sounding.destination);
    out.connect(taps.agent.analyser);
    waitingOut.connect(sounding.destination);

    const { signal } = watching;

    followMicrophone(given, context, sounding, watch, lookStalled, fail, signal);
    const players = linePlayers(OggOpusDecoder, sounding, out, taps.agent.analyser, heard);

    pieces = players.pieces;
    follower = players.follower;
    // On a loudspeaker a voice over such a sound is not told apart from it, so none is made there.
    const waiting = waitingList === undefined || chosen.speaker ? undefined : waitingPlayer(sounding, waitingOut, waitingList, signal);
    watch.start();
    watched = setInterval(() => {
      // The sound's context is left as it is: a held answer suspends it on purpose.
      if (context.state !== "running") wake(context);

      const fault = watch.silence();

      if (fault === null) return lookStalled();

      silence = fault;
      clearInterval(watched);
      fail(new SilentMicrophone(fault));
    }, WATCH_EVERY_MS);
    reporting = setTimeout(() => tell("opened"), REPORT_AFTER_MS);

    // Eased, so that a change of the phone's is not heard as a click.
    const followPhone = (level: number): void => {
      for (const { gain } of [out, waitingOut]) gain.setTargetAtTime(level, sounding.currentTime, 0.05);
    };
    const lines = udpLines(pieces, sounding, out);
    const spoken = onAndroid() ? givingWay(lines, (events) => phoneSound({ ...events, level: followPhone }, phoneDeps(sounding))) : lines;

    return {
      ears: {
        loudspeaker: chosen.speaker,
        speaking: detector.speaking,
        close: () => {
          // Told first: letting go closes what it tells of.
          tell("closed");
          // Let go at once, so that the next open finds the microphone free; the detector is taken down after.
          release();
          void detector.destroy().catch(() => {});
        }
      },
      speaker: spoken,
      udp: lines,
      seatSound: seatSoundOf(given, sounding, out),
      waiting,
      follower,
      taps,
      seatOutput: (level) => seatOutput(sounding, out, level, heard),
      // For sound played past the speaker, which wakes the context for its own lines alone.
      wakeSound: () => {
        if (sounding.state !== "running") wake(sounding);
      }
    };
  } catch (error) {
    // An open a newer one replaced is no failure of the microphone.
    if (!(error instanceof SupersededOpen)) {
      fault = error;
      tell("failed");
    }

    release();

    throw error;
  }
}

// The voice detector on the open microphone; `speaking` asks more of a voice beginning while others sound.
async function voiceDetector(
  MicVAD: typeof import("@ricky0123/vad-web").MicVAD,
  context: AudioContext,
  given: MediaStream,
  assets: string,
  thresholds: ReturnType<typeof thresholdsOf>,
  silenceMs: number,
  handlers: EarHandlers,
  watch: MicrophoneWatch
): Promise<{ speaking: (on: boolean) => void; destroy: () => Promise<void> }> {
  let threshold = thresholds.begin;
  const vad = await MicVAD.new({
    model: "v5",
    baseAssetPath: assets,
    onnxWASMBasePath: assets,
    // One thread: more asks for a cross-origin isolated page.
    ortConfig: (ort) => {
      ort.env.wasm.numThreads = 1;
      ort.env.logLevel = "error";
    },
    audioContext: context,
    getStream: async () => given,
    pauseStream: async () => {},
    resumeStream: async () => given,
    positiveSpeechThreshold: threshold,
    negativeSpeechThreshold: thresholds.end,
    redemptionMs: silenceMs,
    preSpeechPadMs: 0,
    minSpeechMs: 250,
    onFrameProcessed: (probabilities, frame) => {
      watch.frame(probabilities.isSpeech, frame);
      handlers.frame(samplesOf(frame), probabilities.isSpeech >= thresholds.end, probabilities.isSpeech >= threshold);
    },
    onSpeechStart: () => watch.voice(),
    onSpeechRealStart: () => handlers.started()
  });

  return {
    speaking: (on) => {
      threshold = on ? thresholds.speaking : thresholds.begin;
      vad.setOptions({ positiveSpeechThreshold: threshold });
    },
    destroy: () => vad.destroy()
  };
}

// Tells of a microphone muted or ended, and of either sound context breaking.
function followMicrophone(
  given: MediaStream,
  context: AudioContext,
  sounding: AudioContext,
  watch: MicrophoneWatch,
  lookStalled: () => void,
  fail: (error: unknown) => void,
  signal: AbortSignal
): void {
  for (const track of given.getAudioTracks()) {
    watch.muted = track.muted;
    track.addEventListener("ended", () => fail(new Error("the microphone ended")), { signal });
    const muted = (on: boolean): void => {
      watch.muted = on;
      lookStalled();
    };

    track.addEventListener("mute", () => muted(true), { signal });
    track.addEventListener("unmute", () => muted(false), { signal });
  }

  context.addEventListener("error", () => fail(new SilentMicrophone("the microphone's context broke")), { signal });
  sounding.addEventListener("error", () => fail(new SoundShut("the sound's context broke")), { signal });
}

// What plays the talk's lines from their pieces: heard into `out`, and unheard into `tap` for the spectrum of a line
// another device sounds.
function linePlayers(Ogg: typeof OggOpusDecoder, context: AudioContext, out: AudioNode, tap: AudioNode, heard: () => number): { pieces: PieceSpeaker; follower: PieceSpeaker } {
  const fetched = (url: string, signal: AbortSignal): Promise<Response> => fetch(url, { signal });
  const decoderOf = (type: string): Promise<PieceDecoder> | null => {
    if (type.startsWith("audio/wav")) return Promise.resolve(wavDecoder());

    return type.startsWith("audio/ogg") ? pieceDecoder(new Ogg()) : null;
  };
  const playerInto = (into: AudioNode): PieceSpeaker => pieceSpeaker({ fetch: fetched, decoder: decoderOf, output: soundOutput(context, PIECE_RATE, into, heard) });

  return { pieces: playerInto(out), follower: playerInto(tap) };
}

// The talk's lines over UDP, with `pieces` where they cannot be had so.
function udpLines(pieces: PieceSpeaker, context: AudioContext, out: AudioNode): TalkSpeaker & TalkUdp {
  // Apart from `out`'s own level, so that a line over UDP is shut off at once.
  const own = context.createGain();

  own.connect(out);

  return udpSpeaker(pieces, {
    connect: (say, stood) => udpSound({ ...udpBrowser, track: silentTrack(context), lines: 1, play: playedInto(context, own), say, stood }),
    quiet: (on) => void (own.gain.value = on ? 0 : 1),
    every: (ms, run) => {
      const timer = setInterval(run, ms);

      return () => clearInterval(timer);
    },
    now: () => performance.now()
  });
}

// A seat's connection, sending a copy of the microphone's track so that muting it leaves the detector hearing.
const seatSoundOf = (microphone: MediaStream, context: AudioContext, out: AudioNode) => (say: (word: UdpWord) => void, stood: (up: boolean) => void): UdpSound =>
  udpSound({ ...udpBrowser, track: microphone.getAudioTracks()[0]!.clone(), lines: SEAT_LINES, play: playedInto(context, out), say, stood });

// A track that sends silence, by which a connection that only listens shows it is there.
function silentTrack(context: AudioContext): MediaStreamTrack {
  const sink = context.createMediaStreamDestination();
  const silence = context.createConstantSource();

  silence.offset.value = 0;
  silence.connect(sink);
  silence.start();

  return sink.stream.getAudioTracks()[0]!;
}

// A connection's track played into `into`.
const playedInto = (context: AudioContext, into: AudioNode) => (track: MediaStreamTrack): PlayedTrack => {
  const stream = new MediaStream([track]);
  // Chrome hands a sound context nothing of a remote track that no media element plays.
  const kept = new Audio();

  kept.muted = true;
  kept.srcObject = stream;
  void kept.play().catch(() => {});

  const source = context.createMediaStreamSource(stream);

  const heard = context.createGain();

  source.connect(heard).connect(into);

  const stop = (): void => {
    source.disconnect();
    heard.disconnect();
    kept.srcObject = null;
  };

  return { stop, level: (gain) => void (heard.gain.value = gain) };
};

// A closed context refuses both, which is nothing to tell.
const wake = (context: AudioContext): void => void context.resume().catch(() => {});

async function running(context: AudioContext, shut: Error): Promise<void> {
  if (context.state === "running") return;

  const ran = Promise.withResolvers<void>();
  const look = (): void => {
    if (context.state === "running") ran.resolve();
  };
  const timer = setTimeout(() => ran.reject(shut), RUNNING_MS);

  context.addEventListener("statechange", look);

  try {
    await ran.promise;
  } finally {
    clearTimeout(timer);
    context.removeEventListener("statechange", look);
  }
}

const samplesOf = (frame: Float32Array): Int16Array => Int16Array.from(frame, (one) => Math.max(-0x8000, Math.min(0x7fff, Math.round(one * 0x8000))));

async function pieceDecoder(decoder: OggOpusDecoder): Promise<PieceDecoder> {
  await decoder.ready;

  const mono = ({ channelData, errors }: Awaited<ReturnType<OggOpusDecoder["decode"]>>): Float32Array<ArrayBuffer> => {
    if (errors.length > 0) console.warn("live talk: the line's sound did not all decode", errors);

    return (channelData[0] ?? new Float32Array(0)) as Float32Array<ArrayBuffer>;
  };

  return {
    decode: async (bytes) => mono(await decoder.decode(bytes)),
    flush: async () => mono(await decoder.flush()),
    free: () => decoder.free()
  };
}

/** One piece of sound as the player handles it. */
export interface SoundPiece {
  duration: number;
  start: (at: number, ended: () => void) => void;
  stop: () => void;
}

/** What the player asks of a sound context. */
export interface SoundOutput {
  now: () => number;
  // The time on the same clock of the sound that reaches the ear now.
  heard: () => number;
  piece: (samples: Float32Array<ArrayBuffer>) => SoundPiece;
}

export function soundOutput(context: AudioContext, rate = SOUND_RATE, into: AudioNode = context.destination, heard = (): number => heardTime(context)): SoundOutput {
  return {
    now: () => context.currentTime,
    heard,
    piece(samples) {
      const buffer = context.createBuffer(1, samples.length, rate);
      const source = context.createBufferSource();

      buffer.copyToChannel(samples, 0);
      source.buffer = buffer;
      source.connect(into);

      return {
        duration: buffer.duration,
        start(at, ended) {
          source.onended = ended;
          source.start(at);
        },
        stop() {
          source.onended = null;
          source.stop();
        }
      };
    }
  };
}

/** The way to the ear of one seat of a talk of several, loud as that seat alone is set. */
export interface SeatOutput {
  at: (rate: number) => Pick<SoundOutput, "now" | "heard" | "piece">;
  level: (gain: number) => void;
  close: () => void;
}

export function seatOutput(context: AudioContext, into: AudioNode, level: number, heard: () => number): SeatOutput {
  const node = context.createGain();

  // Set at once: eased from full, a muted seat's first sound would be heard.
  node.gain.value = level;
  node.connect(into);

  return {
    at: (rate) => soundOutput(context, rate, node, heard),
    level: (gain) => void node.gain.setTargetAtTime(gain, context.currentTime, LEVEL_EASE_SECONDS),
    close: () => node.disconnect()
  };
}

/** A line's pieces played one after another; whoever made the context closes it. */
export function talkPlayer(output: Pick<SoundOutput, "now" | "piece">): TalkPlayer {
  const playing = new Set<SoundPiece>();
  let next = 0;
  let waiting: (() => void)[] = [];

  const quiet = (): void => {
    for (const done of waiting) done();

    waiting = [];
  };

  return {
    play(sound) {
      const samples = new Int16Array(sound.buffer, sound.byteOffset, sound.byteLength / 2);
      const piece = output.piece(Float32Array.from(samples, (one) => one / 0x8000));
      const at = Math.max(output.now(), next);

      piece.start(at, () => {
        playing.delete(piece);

        if (playing.size === 0) quiet();
      });
      playing.add(piece);
      next = at + piece.duration;

      return { at, seconds: piece.duration };
    },
    async drained() {
      if (playing.size > 0) await new Promise<void>((done) => waiting.push(done));
    },
    close() {
      for (const piece of playing) piece.stop();

      playing.clear();
      quiet();
    }
  };
}

/** A talk's lines as they arrive, one of JSON on each. */
export async function* linesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<LiveTalkLine> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let held = "";

  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      const lines = (held + decoder.decode(next.value, { stream: true })).split("\n");

      held = lines.pop() ?? "";

      for (const line of lines) if (line !== "") yield JSON.parse(line) as LiveTalkLine;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export function talkRoad(chatId: number): TalkRoad & { report: (said: LiveMicrophone) => void; clockAhead: () => Promise<number> } {
  return {
    // How far the server's clock stands ahead of this device's, by the answer that came back soonest; with no answer
    // the two are taken as one.
    async clockAhead() {
      let best = { trip: Infinity, ahead: 0 };

      for (let ask = 0; ask < CLOCK_ASKS; ask++) {
        const sent = Date.now();
        const answer = await $fetch<{ at: number }>(`/api/rooms/${chatId}/live-talk`, { timeout: CLOCK_ASK_MS, retry: 0 }).catch(() => null);
        const got = Date.now();

        if (answer !== null && got - sent < best.trip) best = { trip: got - sent, ahead: answer.at - (sent + got) / 2 };
      }

      return best.ahead;
    },
    // Kept alive past a page being left, and its failure is nothing to the talk.
    report(said) {
      void $fetch(`/api/rooms/${chatId}/live-microphone`, { method: "POST", body: said, keepalive: true }).catch(() => {});
    },
    async speech(messageId, signal) {
      try {
        return linesOf(await $fetch<ReadableStream<Uint8Array>>(`/api/rooms/${chatId}/live-speech`, { method: "POST", body: { messageId }, signal, responseType: "stream" }));
      } catch (error) {
        if ((error as { statusCode?: number }).statusCode === 404) return null;

        throw error;
      }
    }
  };
}
