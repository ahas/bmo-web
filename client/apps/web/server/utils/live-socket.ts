import { joinedBeats, LIVE_VOICE_PHASES, SEAT_REPLACED, VOICE_FAULTS } from "#shared/live-talk";
import { exactMessageIdOf } from "#shared/message-ids";
import { mayWrite } from "#shared/sections";

import { attachmentsStand } from "./console-manifests";
import { exactJson, exactJsonText } from "./exact-json";
import { liveGaps } from "./live-gaps";
import { liveAgent, ownRoomSupervisor } from "./live-talk";
import { holdTalk, replacedBy, unholdTalk } from "./one-talk";
import { speakerOf } from "./console-rooms";
import { signedIn } from "./bundle-relay";
import { openUpstream } from "./old-token";
import { travel } from "./road";
import { openedRoute } from "./opened-routes";
import { forgetRoomList } from "./receiver";
import { roadFetch } from "./road";
import { accountReads } from "./room-reach";
import { sectionAccessOf } from "./section-access";
import { SPEECH_SLOT } from "./slots";
import { udpReport } from "./udp-report";
import { unitAt, unitHeaders } from "./units";

import type { LiveBeat, LiveGap, LiveHeard, LivePlace, LiveVoicePhase, LiveSocketEvent, LiveSocketWord, LiveStages, LiveVoice, UdpLine, UdpWord, SoundRoad } from "#shared/live-talk";
import type { ExactMessageId } from "#shared/types";
import type { SignedIn } from "./accounts";
import type { LiveAgent } from "./live-talk";

// The browser's socket of one live talk (docs/web.md, 「The live talk's socket」): all its sound handed on to the voice
// engine's hearing stream, and each part and other sound the engine tells cut from it and kept by the receiver.

/** The browser's end, as crossws gives it. */
export interface LivePeer {
  // -1 where what was sent waits behind a slow connection.
  send(data: string | Uint8Array): unknown;
  close(code?: number, reason?: string): void;
}

export interface LiveUpgrade {
  url: string;
  headers: Headers;
}

type Frame = string | Uint8Array;

const SAMPLE_BYTES = 2;
export const SAMPLE_RATE = 16_000;
export const UNAUTHORIZED = 1008;
export const FAILED = 1011;
export const TRY_AGAIN = 1013;
// The closes a person's own ending of a talk gives: every other is a lost connection.
const ENDED: ReadonlySet<number> = new Set([1000, 1001, 1005]);
// A part cut this far behind the sound received is one of a backlog.
const BEHIND_MS = 2_000;
const MESSAGE_ID: ReadonlySet<string> = new Set(["messageId"]);
// A sound that is no speech may be told after a part it began before, so this much is held behind a part's end.
const KEPT_BEHIND = 30 * SAMPLE_RATE;
// The bounds the hearing stream takes a word of where a line is heard within.
const MOST_AGO_MS = 60_000;
const MOST_PLACE_MS = 24 * 60 * 60_000;
// How much of a browser's name a log line holds.
const BROWSER_NAME = 160;

/** How often a talk with an open socket is renewed, and how a part the receiver was not there for is posted again. */
export const LIVE_PACE = { renewEveryMs: 5_000, repostEveryMs: 500, repostForMs: 30_000 };

// The statuses that say the receiver, or what stands before it, is not there for now.
const AWAY: ReadonlySet<number> = new Set([502, 503, 504]);

// A call of the receiver's that failed: its status, or none where the call did not reach it or broke off.
export class ReceiverFailure extends Error {
  constructor(readonly status: number | null, message: string) {
    super(message);
  }

  get passing(): boolean {
    return this.status === null || AWAY.has(this.status);
  }
}

// The open sockets of each talk, by room, account and the moment it was switched on: a talk is let go with the last.
const openTalks = new Map<string, number>();
// What each talk's sockets are still posting, which the socket opened after them waits for.
const posting = new Map<string, Promise<void>>();

// How long a talk still counts as held after its last socket, so the gap before the browser opens it again is none.
const HELD_AFTER_MS = 5_000;
// When each room and account last let a talk go.
const letGo = new Map<string, number>();
// The talks a socket of which its person closed, while another still counts.
const endedTalks = new Set<string>();
// The open sockets whose talk the receiver holds, by room.
const heardIn = new Map<number, Set<LiveSocket>>();

/** Tells every socket of the room that holds the talk `talk` that the voice it numbers `voice` is a person's. */
export function holdAsPerson(chatId: number, talk: string, voice: number): void {
  for (const socket of heardIn.get(chatId) ?? []) socket.holdAsPerson(talk, voice);
}

/** Whether the account holds a live talk in the room, on any of its devices. */
export function talkHeld(chatId: number, account: string, now = Date.now()): boolean {
  const talk = `${chatId}:${account}`;

  if ([...openTalks.keys()].some((key) => key.startsWith(`${talk}:`))) return true;

  return now - (letGo.get(talk) ?? -Infinity) < HELD_AFTER_MS;
}

/** One socket more on a talk, and the parts an earlier socket of it was still posting let through first. */
export async function joinTalk(key: string): Promise<void> {
  openTalks.set(key, (openTalks.get(key) ?? 0) + 1);
  await posting.get(key);
}

/** One socket fewer on a talk; true where it was the last. */
export function leaveTalk(key: string): boolean {
  const left = (openTalks.get(key) ?? 1) - 1;

  if (left > 0) openTalks.set(key, left);
  else openTalks.delete(key);

  return left <= 0;
}

// The sound received and not yet let go, as sample numbers of everything received.
class Sound {
  private chunks: Buffer[] = [];
  private start = 0;
  private received = 0;

  get bytes(): number {
    return this.received;
  }

  add(chunk: Buffer): void {
    this.chunks.push(chunk);
    this.received += chunk.length;
  }

  get samples(): number {
    return Math.floor(this.received / SAMPLE_BYTES);
  }

  /** The bytes of samples `from` to `to`, as far as they are held. */
  slice(from: number, to: number): Buffer {
    const held = this.held();

    return Buffer.from(held.subarray(this.at(held, from), this.at(held, to)));
  }

  /** Lets go of everything before sample `to`. */
  drop(to: number): void {
    const held = this.held();
    const taken = this.at(held, to);

    this.start += taken;
    this.chunks = [Buffer.from(held.subarray(taken))];
  }

  private held(): Buffer {
    const held = Buffer.concat(this.chunks);

    this.chunks = [held];

    return held;
  }

  private at(held: Buffer, sample: number): number {
    return Math.min(Math.max(sample * SAMPLE_BYTES - this.start, 0), held.length);
  }
}

function wav(samples: Buffer): Buffer {
  const head = Buffer.alloc(44);

  head.write("RIFF", 0);
  head.writeUInt32LE(36 + samples.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(SAMPLE_RATE, 24);
  head.writeUInt32LE(SAMPLE_RATE * SAMPLE_BYTES, 28);
  head.writeUInt16LE(SAMPLE_BYTES, 32);
  head.writeUInt16LE(SAMPLE_BYTES * 8, 34);
  head.write("data", 36);
  head.writeUInt32LE(samples.length, 40);

  return Buffer.concat([head, samples]);
}

// What was said of the agent's voice at a place in the sound, taken by the first part that ends past it.
interface Note {
  at: number;
  over?: true;
  cut?: { messageId: ExactMessageId; seconds: number };
}

/** What a talk is heard by: the service and waits of an agent, the account its hearing is put to, and the agents the
 * talk is with. */
export type Ears = Pick<LiveAgent, "name" | "account" | "hearing" | "waits"> & { agents: string[] };

export interface Talk {
  chatId: number;
  agent: Ears;
  account: string;
  name: string;
  since: number;
  // The name the receiver holds the talk under.
  talk: string;
  // The words the hearing stream is told of, the most wanted first.
  heard: string[];
  betweenLinesMs: number;
  // The servers the browser asks its address of, where the talk's lines can go over UDP.
  stun?: string[];
}

// Silences the part of a frame, `before` bytes into the socket's sound, that lies before byte `kept`.
function hush(frame: Buffer, before: number, kept: number): void {
  if (kept > before) frame.fill(0, 0, Math.min(kept - before, frame.length));
}

// Who the hearing stream says a voice is.
interface Speaker {
  key?: string | null;
  unknown?: number | null;
  number?: number | null;
  settled?: boolean;
}

// A part or a sound as the hearing stream tells it: where it lies in the sound.
interface Span {
  from: number;
  to: number;
}

interface Part extends Span {
  id?: number;
  text: string;
  // Whether more is expected to follow what was said.
  more?: boolean;
  timings?: { behindMs?: number };
  // How long before the event its speaker stopped.
  quietMs?: number;
  // Whether its speaker speaks on already.
  speaksOn?: boolean;
  speaker?: Speaker;
}

// An event of the hearing stream.
type Hearing =
  | { type: "speaking"; on: boolean }
  // Whether a device's voice is being heard.
  | { type: "background"; on: boolean }
  | { type: "partial"; text?: string; speaker?: Speaker }
  | ({ type: "part" } & Part)
  | ({ type: "sound" } & Span)
  | { type: "quiet"; to: number }
  // Nobody has spoken since the part `part`, told with more to come.
  | { type: "rested"; part: number }
  | { type: "failed"; code?: string; reason?: string };

// A voice the account knows: the key the hearing stream tells it by, and its name.
interface KnownVoice {
  key: string;
  name: string;
}

export interface Opened {
  talk: string;
  voices?: KnownVoice[];
  names: string[];
  betweenLinesMs: number;
  stun?: string[];
  lines?: string[];
  // The sample of all the talk's sound its kept parts reach.
  kept?: number;
}

// A browser's beat; null where any of it is not what it says it is, so nothing else of it reaches a log.
function beatOf({ n, sleptMs, unmadeMs, hidden, offline, broke }: LiveBeat): LiveBeat | null {
  const numbers = [n, sleptMs, unmadeMs].every(Number.isFinite) && (broke === null || Number.isFinite(broke));

  return numbers && typeof hidden === "boolean" && typeof offline === "boolean" ? { n, sleptMs, unmadeMs, hidden, offline, broke } : null;
}

// A gap of a line as a browser told it, its whole numbers alone kept; none where its place or length is none.
function gapOf(told: Partial<LiveGap> | undefined): LiveGap | null {
  const whole = (one: unknown): one is number => Number.isSafeInteger(one) && (one as number) >= 0;

  if (told === undefined || !whole(told?.atMs) || !whole(told.gapMs)) return null;

  return { atMs: told.atMs, gapMs: told.gapMs, ...(whole(told.bytes) ? { bytes: told.bytes } : {}), ...(whole(told.waitMs) ? { waitMs: told.waitMs } : {}) };
}

// What the screen is told of a voice; none where the hearing stream numbered nobody.
function voiceOf(speaker: Speaker | undefined, name: string | null, unknown: number | null): LiveVoice | null {
  return typeof speaker?.number !== "number" ? null : { number: speaker.number, speaker: name, unknown, settled: speaker.settled === true };
}

export function receiverAt(path: string, method: string, body?: FormData | string, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<Response> {
  const unit = unitAt("RECEIVER");

  if (unit === null) throw new Error("no receiver is named");

  return roadFetch(`${unit.address}${path}`, {
    method,
    headers: { ...unitHeaders(unit), ...(typeof body === "string" ? { "content-type": "application/json" } : {}), ...headers },
    body,
    signal
  }).catch((error: unknown) => {
    throw new ReceiverFailure(null, `the receiver was not reached: ${String(error)}`);
  });
}

// The talk opened at the receiver, under its name there; null where the receiver refuses it, and thrown where it
// does not serve.
async function openTalk(chatId: number, account: string, name: string, since: number): Promise<Opened | null> {
  const answer = await receiverAt(`/rooms/${chatId}/live-talks`, "POST", JSON.stringify({ account: Number(account), name, since, tellsSounded: true }));

  if (!answer.ok) {
    const said = `${answer.status} ${await answer.text().catch(() => "")}`;

    if (answer.status >= 500) throw new ReceiverFailure(answer.status, `the receiver answered ${said}`);

    console.warn(`room ${chatId}: a live talk was not opened: ${said}`);

    return null;
  }

  return (await answer.json()) as Opened;
}

// Whether the login may change a room through the console, which the route guard judges of requests and not of upgrades.
export async function mayTalk(signed: SignedIn, chatId: number): Promise<boolean> {
  if (signed.id === null) return false;

  if (!signed.administrator) {
    const opened = openedRoute("GET", `/api/rooms/${chatId}/live`);
    const access = await sectionAccessOf(String(signed.id), { key: String(signed.id) });

    if (opened === null || !(opened.sections ?? []).some((section) => mayWrite(access, section))) return false;
  }

  return await accountReads(signed.id, chatId);
}

async function* jsonLines(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let held = "";

  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    const lines = (held + decoder.decode(next.value, { stream: true })).split("\n");

    held = lines.pop()!;

    for (const line of lines) yield JSON.parse(line);
  }
}

export class LiveSocket {
  private upstream: WebSocket | null = null;
  // What the browser sent before the hearing stream stood open.
  private waiting: Frame[] = [];
  // The text message of the lines said before, the latest the receiver answered.
  private saidBefore: string | null = null;
  private readonly sound = new Sound();
  private notes: Note[] = [];
  protected talk: Talk | null = null;
  private key: string | null = null;
  // The names voices are known by, by the hearing stream's keys.
  private readonly names = new Map<string, string>();
  // The parts and sounds are posted one at a time, in the order they were told, and what follows them waits its turn.
  private posted: Promise<void> = Promise.resolve();
  protected over = false;
  // The sample of all the talk's sound this socket's first one is, where its browser says.
  protected base: number | null = null;
  // The bytes at the start of this socket's sound that were kept already, which the hearing stream is given as silence.
  protected hushed = 0;
  private renewal: ReturnType<typeof setInterval> | null = null;
  // The renewal still unanswered, which the talk's letting go waits for.
  private renewing: Promise<void> | null = null;
  // Whether the connection was lost rather than closed by its person.
  private lost = true;
  // Whether its person ended the talk, the socket kept for its last words alone.
  protected leaving = false;
  // Whether another talk of its account took its talk's place, which ends it as its person does.
  private replacedByAnother = false;
  private readonly openedAt = Date.now();
  // When this socket's first and latest sound came, and what was beaten before the talk was open.
  private soundedFirst: number | null = null;
  private soundedLast: number | null = null;
  private beaten: LiveBeat | null = null;
  // The samples received as the latest part of a backlog was told, and the kept part of it still to be answered.
  private backlogTo: number | null = null;
  private owed: number | null = null;
  // The part last kept, by the hearing stream's number for it.
  private lastKept: { part: number; messageId: ExactMessageId } | null = null;
  // The sample the last part told ends at.
  private partTo = 0;
  // Whether the receiver was told that words are being heard, and how often it was told so.
  private hearingOn = false;
  private hearings = 0;
  // Counts the words so far told, so that a clear leaves newer ones standing.
  private saidSoFar = 0;
  // What was told of the hearing, in the order it changed.
  private toldHearing: Promise<unknown> = Promise.resolve();
  // What stops the line now sent over UDP.
  private sendingLine: AbortController | null = null;

  private browser: string | null = null;

  constructor(protected readonly peer: LivePeer) {}

  async open(request: LiveUpgrade): Promise<void> {
    this.browser = request.headers.get("user-agent")?.slice(0, BROWSER_NAME) ?? null;

    try {
      await this.start(request);
    } catch (error) {
      console.warn(`live talk: a socket did not open: ${String(error)}`);
      this.fail("unreachable", FAILED);
    }
  }

  protected async start(request: LiveUpgrade): Promise<void> {
    const asked = new URL(request.url, "http://console.invalid");
    const chatId = Number(/\/rooms\/(-?\d+)\/live$/.exec(asked.pathname)?.[1] ?? NaN);
    const since = asked.searchParams.get("since") ?? "";
    const at = asked.searchParams.get("at") ?? "";

    this.base = /^\d{1,15}$/.test(at) ? Number(at) : null;
    this.leaving = asked.searchParams.get("leaving") === "1";
    const signed = await signedIn(request);

    if (signed === "unanswered") return this.shut(TRY_AGAIN, "the accounts do not answer");

    if (signed === null || !Number.isSafeInteger(chatId) || !/^\d{1,15}$/.test(since) || !(await mayTalk(signed, chatId))) {
      return this.shut(UNAUTHORIZED, "unauthorized");
    }

    // A console just started knows no voice engine yet, which is not there being none.
    if (!(await attachmentsStand())) return this.shut(TRY_AGAIN, "the attached services are not known yet");

    const agent = await liveAgent(chatId, signed, await ownRoomSupervisor(chatId));

    if (agent === null || agent.waits === null) {
      console.warn(`room ${chatId}: no live talk is held here: ${agent === null ? "no agent here talks live" : `${agent.name} has no waits`}`);

      return this.fail("unavailable", UNAUTHORIZED);
    }

    const speaker = await speakerOf(signed);

    if (this.over) return;

    const key = `${chatId}:${speaker.account}:${since}`;

    if (this.refusedAsReplaced(speaker.account, key)) return;

    let opened: Opened | null = null;

    try {
      // So that the receiver's answer counts what an earlier socket of the talk was still posting.
      await joinTalk(key);
      opened = await openTalk(chatId, speaker.account, speaker.name, Number(since));
    } finally {
      if (opened === null) leaveTalk(key);
    }

    if (opened === null) return this.fail("unavailable", UNAUTHORIZED);

    await this.carry(key, { chatId, agent: { ...agent, agents: [agent.name] }, account: speaker.account, name: speaker.name, since: Number(since), talk: opened.talk, heard: opened.names, betweenLinesMs: opened.betweenLinesMs, stun: opened.stun }, opened);
  }

  /** The talk opened for this socket, counted under `key`, heard from here on. */
  protected async carry(key: string, talk: Talk, opened: Opened): Promise<void> {
    this.key = key;
    this.learn(opened.voices);
    this.hearAfter(opened.lines);
    this.talk = talk;

    // The socket may have closed while the talk was opened, its close having found no talk to let go.
    if (this.over) return await this.release();

    // Another talk of the account may have opened while this one did.
    if (this.refusedAsReplaced(talk.account, key)) return;

    const name = this.talkName(key);

    if (name !== null && !this.leaving) holdTalk(talk.account, name, key, this);

    this.hushKept(opened.kept ?? 0);
    this.watchGaps(key);
    this.renewal = setInterval(() => this.renew(), LIVE_PACE.renewEveryMs);
    heardIn.set(talk.chatId, (heardIn.get(talk.chatId) ?? new Set()).add(this));

    this.hear(talk);
  }

  /** The name the talk counts under as its account's one talk; null where it counts as none. */
  protected talkName(key: string): string | null {
    return key;
  }

  /** Shuts the socket where a later talk of the account replaced this one; a talk's last words are still taken. */
  protected refusedAsReplaced(account: string, key: string): boolean {
    const name = this.talkName(key);
    const by = name === null || this.leaving ? null : replacedBy(account, name);

    if (by === null) return false;

    this.superseded(by, key);

    return true;
  }

  superseded(by: string, key = this.key): void {
    // A seat taken over under the same count goes on, so that talk is not ended.
    if (by !== key) this.replacedByAnother = true;
    this.fail("replaced", SEAT_REPLACED);
  }

  private keepForLastWords(): void {
    this.leaving = true;
    if (this.talk !== null) unholdTalk(this.talk.account, this);
  }

  /** Whether this socket carries on a talk an earlier one sent sound of. */
  protected resumed(): boolean {
    return (this.base ?? 0) > 0;
  }

  private watchGaps(key: string): void {
    liveGaps.join(key, this.resumed(), Date.now());

    if (this.soundedFirst !== null) liveGaps.sound(key, this.soundedFirst, this.soundedLast!);
    if (this.beaten !== null) this.logGap(key, this.beaten);
  }

  private logGap(key: string, beat: LiveBeat): void {
    const gap = liveGaps.beat(key, beat, Date.now());

    if (gap !== null) console.info(`live talk ${key}: sound gap ${JSON.stringify(gap)}`);
  }

  private learn(voices: KnownVoice[] = []): void {
    for (const { key, name } of voices) this.names.set(key, name);
  }

  // Absent lines say nothing of what was said before; an empty list says nothing was.
  private hearAfter(lines: string[] | undefined): void {
    if (lines === undefined) return;

    const word = JSON.stringify({ lines });

    if (word === this.saidBefore) return;

    this.saidBefore = word;
    if (this.upstream?.readyState === WebSocket.OPEN) this.upstream.send(word);
  }

  // Sound sent again that a kept part already holds is silenced, so that no part is cut from it a second time.
  private hushKept(kept: number): void {
    if (this.base === null) return;

    this.hushed = Math.max(kept - this.base, 0) * SAMPLE_BYTES;

    let before = 0;

    // All that was received still waits for the hearing stream, in the very buffers the parts are cut from.
    for (const frame of this.waiting) {
      if (typeof frame === "string") continue;

      hush(frame as Buffer, before, this.hushed);
      before += frame.length;
    }
  }

  private hear({ agent, talk, heard, betweenLinesMs, stun }: Talk): void {
    const unit = unitAt(SPEECH_SLOT);

    if (unit === null) return this.fail("unreachable", FAILED);

    const target = new URL(`${unit.address}/hearing-streams`);

    target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
    target.search = new URLSearchParams({
      talk,
      silenceMs: String(agent.waits!.silenceMs),
      patienceMs: String(agent.waits!.patienceMs),
      ...(this.names.size === 0 ? {} : { expected: [...this.names.keys()].join(",") }),
      ...(heard.length === 0 ? {} : { names: heard.join(",") }),
      ...(agent.hearing === null ? {} : { service: String(agent.hearing) }),
      ...(agent.agents.length === 0 ? {} : { agents: agent.agents.join(",") })
    }).toString();

    openUpstream(target, new Headers({ ...unitHeaders(unit), "owner-key": String(agent.account) }), `${unit.address}/hearing-streams`, travel, {
      socket: (socket) => {
        this.upstream = socket;
        if (this.over) socket.close();
      },
      open: (socket) => {
        if (this.saidBefore !== null) socket.send(this.saidBefore);
        for (const frame of this.waiting.splice(0)) socket.send(frame);
        this.tell({ type: "ready", betweenLinesMs, ...(stun && { stun }) });
      },
      message: (message) => this.heard(String(message.data)),
      close: () => this.fail("hearing-lost", FAILED)
    });
  }

  /** The bytes of sound this socket was sent. */
  protected get heardBytes(): number {
    return this.sound.bytes;
  }

  /** A frame of the browser's: sound, or one of the words of `LiveSocketWord`. */
  message(data: Frame): void {
    if (this.over) return;

    if (typeof data !== "string") {
      const chunk = Buffer.from(data);

      hush(chunk, this.sound.bytes, this.hushed);
      this.sound.add(chunk);
      this.forward(chunk);
      this.soundedLast = Date.now();
      this.soundedFirst ??= this.soundedLast;
      if (this.key !== null) liveGaps.sound(this.key, this.soundedLast);

      return;
    }

    let word: LiveSocketWord;

    try {
      word = JSON.parse(data) as LiveSocketWord;
    } catch {
      return;
    }

    // Words said of the agent's voice while words are heard may come after those words ended, so they stand where
    // the last part did.
    const at = this.hearingOn ? this.partTo : this.sound.samples;

    switch (word?.type) {
      case "leaving":
        this.keepForLastWords();
        break;
      case "over":
        this.notes.push({ at, over: true });
        break;
      case "cut": {
        const messageId = exactMessageIdOf(word.messageId);

        if (messageId !== null && Number.isFinite(word.seconds)) this.notes.push({ at, cut: { messageId, seconds: word.seconds } });
        break;
      }
      case "uncut":
        // What was said since the last `over`; an earlier part still to come keeps its own.
        this.notes.splice(Math.max(this.notes.findLastIndex((note) => note.over === true), 0));
        break;
      case "sounded": {
        const messageId = exactMessageIdOf(word.messageId);

        if (messageId !== null && Number.isFinite(word.agoMs) && Number.isFinite(word.playMs)) void this.sounded(messageId, word.agoMs, word.playMs);
        break;
      }
      case "heard":
        this.lineHeard(word);
        break;
      case "voice-fault": {
        const messageId = exactMessageIdOf(word.messageId);

        const gap = gapOf(word.gap);

        if (messageId !== null && VOICE_FAULTS.includes(word.code) && this.talk !== null) void this.say(this.talk, `live-lines/${messageId}/voice-faults`, "PUT", { code: word.code, ...(gap === null ? {} : { gap }) });
        break;
      }
      case "beat": {
        const beat = beatOf(word);

        if (beat !== null) this.beat(beat);
        break;
      }
      case "udp":
        if (word.udp === "failed") this.udpFailed(word);
        else this.connecting(word);
        break;
      case "road":
        if (word.road === "udp" || word.road === "websocket") this.roadTold(word.road);
        break;
      case "line": {
        const { briefingId, from, n } = word;

        if (this.talk !== null && Number.isSafeInteger(briefingId) && Number.isFinite(from) && from >= 0 && Number.isSafeInteger(n)) void this.sendLine(this.talk, briefingId, from, n);
        break;
      }
      case "line-stop":
        this.stopLine();
        break;
    }
  }

  // Handed to the hearing stream that stands now alone: a place that waited would be a wrong one.
  private lineHeard({ briefingId, phase, second, at }: { briefingId: number; phase: LiveVoicePhase } & LivePlace): void {
    if (!Number.isSafeInteger(briefingId) || !LIVE_VOICE_PHASES.includes(phase) || !Number.isFinite(second) || !Number.isFinite(at)) return;

    const placeMs = Math.round(second * 1000);
    const agoMs = Math.max(0, Math.round(Date.now() - at));

    if (agoMs > MOST_AGO_MS || Math.abs(placeMs) > MOST_PLACE_MS || this.upstream?.readyState !== WebSocket.OPEN) return;

    this.upstream.send(JSON.stringify({ heard: { briefingId, phase, placeMs, agoMs } }));
  }

  /** What this socket's log lines about its sound are headed with. */
  protected loggedAs(): string {
    return `live talk ${this.key ?? "not opened"}`;
  }

  private roadTold(road: SoundRoad): void {
    console.info(`${this.loggedAs()}: sound road ${road}`);
  }

  private udpFailed(word: Extract<UdpWord, { udp: "failed" }>): void {
    const report = udpReport(word);

    if (report !== null) console.info(`${this.loggedAs()}: sound over UDP failed ${JSON.stringify({ ...report, browser: this.browser })}`);
  }

  /** What the browser says of its connection over UDP; a talk of one's is its listener's alone. */
  protected connecting(word: Exclude<UdpWord, { udp: "failed" }>): void {
    if (word.udp === "off") this.stopLine();
    else if (word.udp === "offer" && typeof word.sdp === "string" && this.talk !== null) void this.offered(this.talk, word.sdp);
  }

  private async offered(talk: Talk, sdp: string): Promise<void> {
    const answer = await this.say(talk, "live-talks/udp", "PUT", { since: talk.since, sdp });
    const said = (await answer?.json().catch(() => null)) as { udp?: unknown; sdp?: unknown } | null | undefined;

    this.tell(said?.udp === "answer" && typeof said.sdp === "string" ? { type: "udp", udp: "answer", sdp: said.sdp } : { type: "udp", udp: "none" });
  }

  // A line asked over the talk's connection, told of as the receiver sends it; lost where it says neither how it ended
  // nor that it was lost, unless it was stopped from here.
  private async sendLine(talk: Talk, briefingId: number, from: number, n: number): Promise<void> {
    this.stopLine();

    const stopped = new AbortController();
    let settled = false;

    this.sendingLine = stopped;

    try {
      const body = JSON.stringify({ account: Number(talk.account), since: talk.since, briefingId, from });
      const answer = await receiverAt(`/rooms/${talk.chatId}/live-talks/line`, "POST", body, {}, stopped.signal);

      if (!answer.ok || answer.body === null) throw new ReceiverFailure(answer.status, `the receiver answered ${answer.status}`);

      for await (const said of jsonLines(answer.body)) {
        if (stopped.signal.aborted) return;

        const { began, ended, lost } = said as Omit<UdpLine, "n">;

        settled ||= ended !== undefined || lost === true;
        this.tell({ type: "line", n, began, ended, lost });
      }
    } catch (error) {
      if (!stopped.signal.aborted) console.warn(`room ${talk.chatId}: a line was not sent over UDP: ${String(error)}`);
    }

    if (!settled && !stopped.signal.aborted) this.tell({ type: "line", n, lost: true });
  }

  private stopLine(): void {
    this.sendingLine?.abort();
    this.sendingLine = null;
  }

  holdAsPerson(talk: string, voice: number): void {
    if (!this.over && this.talk?.talk === talk) this.forward(JSON.stringify({ person: voice }));
  }

  private beat(beat: LiveBeat): void {
    this.tell({ type: "beat", n: beat.n });

    if (this.key !== null) this.logGap(this.key, beat);
    else this.beaten = this.beaten === null ? beat : { n: beat.n, ...joinedBeats(this.beaten, beat) };
  }

  // While a socket of it is open, the receiver holds the talk as standing.
  protected renew(): void {
    const talk = this.talk!;

    this.renewOnce(() => this.say(talk, "live-talks", "PUT", { since: talk.since }));
  }

  /** One renewal at a time, which the talk's letting go waits for. */
  protected renewOnce(renewal: () => Promise<unknown>): void {
    if (this.renewing !== null) return;

    this.renewing = renewal().then(() => {
      this.renewing = null;
    });
  }

  /** Where one of the talk's writes goes and what goes with it; null where this talk has no such write. */
  protected routed(talk: Talk, path: string): { path: string; headers?: Record<string, string> } | null {
    return { path: `/rooms/${talk.chatId}/${path}` };
  }

  /** The talk opened again where the receiver holds it no longer. */
  protected async reopen(talk: Talk): Promise<void> {
    const opened = await openTalk(talk.chatId, talk.account, talk.name, talk.since);

    if (opened !== null) this.reopened(talk, opened);
  }

  protected reopened(talk: Talk, opened: Opened): void {
    talk.talk = opened.talk;
    this.learn(opened.voices);
    this.hearAfter(opened.lines);
  }

  /** The talk's last socket gone: the receiver told, `lost` where its person did not end it. */
  protected async letTalkGo(talk: Talk, lost: boolean): Promise<void> {
    letGo.set(`${talk.chatId}:${talk.account}`, Date.now());
    await receiverAt(`/rooms/${talk.chatId}/live-talks`, "DELETE", JSON.stringify({ account: Number(talk.account), since: talk.since, lost }));
  }

  // Told at once, so that newer words no longer take the line back.
  private async sounded(messageId: ExactMessageId, agoMs: number, playMs: number): Promise<void> {
    if (this.talk === null) return;

    const whole = (ms: number): number => Math.max(0, Math.round(ms));
    const answer = await this.say(this.talk, `live-lines/${messageId}/sounded`, "PUT", { agoMs: whole(agoMs), playMs: whole(playMs) });
    const said = (await answer?.json().catch(() => null)) as { stages?: LiveStages | null; lines?: string[] } | null | undefined;

    this.hearAfter(said?.lines);
    if (said?.stages) this.tell({ type: "stages", messageId, stages: said.stages });
  }

  // Words are being heard, begun `ago` ms back where given, or all that was heard has been told: a send of the
  // agent's waits for them.
  private hearingIs(talk: Talk, on: boolean, ago?: () => number): Promise<unknown> {
    this.hearingOn = on;
    this.toldHearing = this.toldHearing.then(() => this.say(talk, "live-hearing", "PUT", { on, ...(ago && { agoMs: ago() }) }));

    return this.toldHearing;
  }

  private forward(frame: Frame): void {
    if (this.upstream?.readyState === WebSocket.OPEN) this.upstream.send(frame);
    else this.waiting.push(frame);
  }

  // An event of the hearing stream.
  private heard(raw: string): void {
    // A part told after the socket closed is not kept: its talk may already be let go.
    if (this.over) return;

    let event: Hearing;

    try {
      event = JSON.parse(raw) as Hearing;
    } catch {
      return;
    }

    switch (event.type) {
      case "speaking": {
        const { on } = event;

        if (on) {
          this.hearings++;
          void this.hearingIs(this.talk!, true);
          this.queue(() => this.tell({ type: "speaking", on }));

          break;
        }

        const heard = this.hearings;
        const said = this.saidSoFar;

        this.queue(async () => {
          this.tell({ type: "speaking", on });
          // Words may have shown of what no part was made of.
          this.settled(said);
          // Told once every part was, so after the parts before it, and not where words began since.
          if (this.hearingOn && heard === this.hearings) await this.hearingIs(this.talk!, false);
        });
        break;
      }
      case "background": {
        const { on } = event;

        this.queue(() => this.tell({ type: "background", on }));
        break;
      }
      case "partial": {
        this.saidSoFar++;
        this.partial(event.text ?? "", event.speaker);
        break;
      }
      case "part":
        this.part(raw, event);
        break;
      case "sound":
        this.noise(raw, event);
        break;
      case "quiet": {
        const { to } = event;
        const caughtUp = this.backlogTo !== null && to >= this.backlogTo;

        this.sound.drop(to);
        if (caughtUp) this.backlogTo = null;
        this.queue(async () => {
          this.tell({ type: "quiet", to });
          if (!caughtUp || this.owed === null) return;

          const part = this.owed;

          this.owed = null;
          await this.rest(part);
        });
        break;
      }
      case "rested": {
        const { part } = event;

        this.queue(() => this.rest(part));
        break;
      }
      case "failed":
        this.tell({ type: "failed", code: event.code ?? "failed", ...(event.reason === undefined ? {} : { reason: event.reason }) });
        break;
    }
  }

  // The words so far of the part being said, as the hearing tells them.
  protected partial(text: string, speaker: Speaker | undefined): void {
    const name = this.names.get(speaker?.key ?? "") ?? null;

    this.tell({ type: "partial", text, voice: voiceOf(speaker, name, speaker?.unknown ?? null) });
  }

  // What was said up to the `said`th words so far is kept, or left nothing.
  private settled(said: number): void {
    if (said === this.saidSoFar) this.wordsSettled();
  }

  /** No words so far are newer than what has been kept. */
  protected wordsSettled(): void {}

  // Nobody has spoken since the part `part`, where it is still the last kept.
  private async rest(part: number): Promise<void> {
    if (this.lastKept?.part === part) await this.say(this.talk!, "live-rests", "POST", { messageId: this.lastKept.messageId });
  }

  private queue(next: () => void | Promise<void>): void {
    this.posted = this.posted.then(next);
    if (this.key !== null) posting.set(this.key, this.posted);
  }

  // The event as the hearing told it, with where it lies in all the talk's sound.
  private placed(raw: string, span: { start?: number; end: number }): string {
    if (this.base === null) return raw;

    const { start, end } = span;

    return JSON.stringify({ ...(JSON.parse(raw) as object), ...(start === undefined ? {} : { start: this.base + start }), end: this.base + end });
  }

  private part(raw: string, part: Part): void {
    const talk = this.talk!;
    const sound = wav(this.sound.slice(part.from, part.to));
    const told = Date.now();
    const said = this.saidSoFar;

    this.sound.drop(part.to - KEPT_BEHIND);
    this.partTo = part.to;

    const taken = this.notes.filter((note) => note.at < part.to);

    this.notes = this.notes.filter((note) => note.at >= part.to);
    // Counted as it is told, so that an end told after it ends this too.
    if (part.speaksOn === true) this.hearings++;

    // A part of a backlog is answered only once the hearing has caught up with what had come, so the rest is one answer.
    const behind = (part.timings?.behindMs ?? 0) >= BEHIND_MS && part.more !== true && part.id !== undefined;
    const heard = behind ? JSON.stringify({ ...(JSON.parse(raw) as object), more: true }) : raw;

    if (behind) this.backlogTo = this.sound.samples;

    const cut = taken.findLast((note) => note.cut !== undefined)?.cut;

    this.queue(async () => {
      try {
        const kept = await this.keepPart(talk, this.placed(heard, { end: part.to }), part, told, sound, cut);

        // A part that left nothing answers nothing, so an earlier one is still owed its answer.
        if (kept.messageId !== null && part.id !== undefined) {
          this.lastKept = { part: part.id, messageId: kept.messageId };
          this.owed = behind ? part.id : null;
        }
        // The kept part ended the hearing told before it, and no other is told while the speaker goes on.
        // Begun where this part ended, so that the next part's end is past it.
        if (part.speaksOn === true) void this.hearingIs(talk, true, () => Date.now() - told + (part.quietMs ?? 0));

        this.settled(said);
        this.tell({ type: "part", ...kept, text: part.text, to: part.to });
      } catch (error) {
        this.settled(said);
        console.warn(`room ${talk.chatId}: a part of a live talk was not kept: ${String(error)}`);
        this.tell({ type: "failed", code: "unkept", to: part.to });
      }
    });
  }

  // A sound that is no speech: kept in the room, and nothing of it told to the browser.
  private noise(raw: string, { from, to }: Span): void {
    const talk = this.talk!;

    if (this.routed(talk, "live-sounds") === null) return;
    const sound = wav(this.sound.slice(from, to));
    const told = Date.now();

    this.queue(async () => {
      try {
        const placed = this.placed(raw, { start: from, end: to });

        await this.send(talk, "live-sounds", "sound.wav", sound, told, (form) => form.set("sound", placed));
        forgetRoomList();
      } catch (error) {
        console.warn(`room ${talk.chatId}: a sound of a live talk was not kept: ${String(error)}`);
      }
    });
  }

  // A write of the talk's to the receiver, the talk opened again once where it is held no longer.
  private async call(talk: Talk, path: string, method: "POST" | "PUT", body: () => FormData | string, reopens = (): boolean => true): Promise<Response> {
    const post = (): Promise<Response> => {
      const to = this.routed(talk, path);

      if (to === null) throw new ReceiverFailure(404, `this talk has no ${path}`);

      return receiverAt(to.path, method, body(), to.headers);
    };
    let answer = await post();

    if (answer.status === 404 && ((await answer.clone().json().catch(() => null)) as { code?: unknown } | null)?.code === "no-talk" && reopens()) {
      await this.reopen(talk);
      answer = await post();
    }

    if (!answer.ok) throw new ReceiverFailure(answer.status, `the receiver answered ${answer.status} ${await answer.text().catch(() => "")}`);

    return answer;
  }

  // A form of the talk and its sound, `told` the moment the hearing stream told of it, posted again for a while
  // where the receiver is not there.
  private async send(talk: Talk, path: string, name: string, sound: Buffer, told: number, fill: (form: FormData) => void): Promise<string> {
    const filled = (): FormData => {
      const form = new FormData();

      form.set("talk", talk.talk);
      form.set("lag", String(Date.now() - told));
      fill(form);
      form.set("file", new File([new Uint8Array(sound)], name, { type: "audio/wav" }));

      return form;
    };
    const until = Date.now() + LIVE_PACE.repostForMs;
    let answer: Response | null = null;

    while (answer === null) {
      try {
        answer = await this.call(talk, path, "POST", filled);
      } catch (error) {
        if (!(error instanceof ReceiverFailure && error.passing) || Date.now() >= until) throw error;

        await new Promise((resolve) => setTimeout(resolve, LIVE_PACE.repostEveryMs));
      }
    }

    return answer.text();
  }

  // What the receiver is told beside the talk's sound; a failure is logged and the talk goes on.
  private async say(talk: Talk, path: string, method: "POST" | "PUT", said: Record<string, unknown>): Promise<Response | null> {
    if (this.routed(talk, path) === null) return null;

    try {
      // A socket closed by the time of the answer opens no talk again that nobody would let go.
      return await this.call(talk, path, method, () => exactJsonText({ account: Number(talk.account), talk: talk.talk, ...said }, MESSAGE_ID), () => !this.over);
    } catch (error) {
      console.warn(`room ${talk.chatId}: the receiver was not told of a live talk's ${path}: ${String(error)}`);

      return null;
    }
  }

  private async keepPart(talk: Talk, raw: string, part: Part, told: number, sound: Buffer, cut: Note["cut"]): Promise<LiveHeard> {
    const answer = await this.send(talk, "live-parts", "part.wav", sound, told, (form) => {
      form.set("part", raw);
      if (cut !== undefined) form.set("cut", exactJsonText(cut, MESSAGE_ID));
    });
    const { messageId, speaker, unknown, held, lines } = exactJson(answer, MESSAGE_ID) as {
      messageId: ExactMessageId | null;
      speaker?: string | null;
      unknown?: number | null;
      held?: { messageId: ExactMessageId }[];
      lines?: string[];
    };

    this.hearAfter(lines);

    if (messageId !== null) forgetRoomList();
    if (typeof speaker === "string" && typeof part.speaker?.key === "string") this.names.set(part.speaker.key, speaker);

    return { messageId, voice: voiceOf(part.speaker, speaker ?? null, unknown ?? null), held: (held ?? []).map((line) => line.messageId) };
  }

  protected tell(event: LiveSocketEvent): void {
    if (!this.over) this.peer.send(JSON.stringify(event));
  }

  protected fail(code: string, closing: number): void {
    this.tell({ type: "failed", code });
    this.shut(closing, code);
  }

  protected shut(code: number, reason: string): void {
    if (this.over) return;

    this.peer.close(code, reason);
    void this.close(code);
  }

  /** The socket is gone: the parts already told are kept before the talk is let go. */
  async close(code?: number): Promise<void> {
    if (this.over) return;

    this.over = true;
    this.lost = !this.replacedByAnother && (code === undefined || !ENDED.has(code));
    this.logClose(code);
    if (this.renewal !== null) clearInterval(this.renewal);
    this.unlist();
    if (this.talk !== null) unholdTalk(this.talk.account, this);
    this.upstream?.close();
    this.stopLine();
    await this.release();
  }

  private unlist(): void {
    if (this.talk === null) return;

    const sockets = heardIn.get(this.talk.chatId);

    sockets?.delete(this);
    if (sockets?.size === 0) heardIn.delete(this.talk.chatId);
  }

  private logClose(code: number | undefined): void {
    const now = Date.now();
    const sinceSoundMs = this.soundedLast === null ? null : now - this.soundedLast;

    console.info(`live talk ${this.key ?? "not opened"}: socket closed ${JSON.stringify({ code: code ?? null, openMs: now - this.openedAt, sinceSoundMs })}`);
  }

  private async release(): Promise<void> {
    const { key, talk } = this;

    // A talk still being opened is let go by `start` once it is.
    if (key === null || talk === null) return;

    this.key = null;
    if (!this.lost) endedTalks.add(key);

    const posted = this.posted;

    await posted;
    if (posting.get(key) === posted) posting.delete(key);
    // So that a talk a renewal opens again is let go too.
    await this.renewing;

    if (!leaveTalk(key)) return;

    // Its person's close of any socket ends the talk, though one that was lost before may be noticed after it.
    const lost = !endedTalks.delete(key);

    if (!lost) liveGaps.forget(key);

    try {
      await this.letTalkGo(talk, lost);
    } catch (error) {
      console.warn(`room ${talk.chatId}: a live talk was not let go: ${String(error)}`);
    }
  }
}
