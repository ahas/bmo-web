import { createHash } from "node:crypto";

import { exactJson } from "./exact-json";
import { attachmentsStand } from "./console-manifests";
import { speakerOf } from "./console-rooms";
import { SEAT_REPLACED, VOICED_FRAME } from "#shared/live-talk";
import { TALK_TOKEN } from "#shared/talk-link";
import { cookiesOf, signedIn } from "./bundle-relay";
import { seatEars } from "./live-talk";
import { replacedBy } from "./one-talk";
import { FAILED, joinTalk, leaveTalk, LiveSocket, mayTalk, ReceiverFailure, receiverAt, SAMPLE_RATE, TRY_AGAIN, UNAUTHORIZED } from "./live-socket";
import { openUpstream } from "./old-token";
import { travel } from "./road";
import { SPEECH_SLOT } from "./slots";
import { guestSeatOf, SEAT_SECRET_HEADER } from "./talk-links";
import { unitAt, unitHeaders } from "./units";

import type { GroupTalk, LiveSocketEvent, UdpSaid, UdpWord } from "#shared/live-talk";
import type { Ears, LivePeer, LiveUpgrade, Opened, Talk } from "./live-socket";

// The browser's socket of one person's seat in a talk of several (docs/web.md, 「The talk of several」): heard and
// posted as a talk of one, its sound shared with the other seats by the receiver, whose own socket of the seat this
// one carries both ways.

/** What the receiver answers as a person is seated. */
export interface SeatJoined extends Opened {
  seat: number;
  silenceMs: number;
  patienceMs: number;
  groupTalk: GroupTalk;
}

/** Who a socket's seat is for, as its upgrade says. */
export interface Seated {
  chatId: number;
  account: number;
  name: string;
  // What the sockets of this seat are counted under.
  key: string;
}

// A seat keeps its talk's name across switching on, so where its sound lies counts from the moment it was switched on.
const SAMPLES_PER_MS = SAMPLE_RATE / 1000;
// How long the others' sound is dropped once a slow browser's connection is found waiting.
const SLOW_REST_MS = 500;
// A frame the receiver takes is no longer than half a second of sound.
const FRAME_BYTES = SAMPLE_RATE;
const HEAD_BYTES = 12;
const EXACT: ReadonlySet<string> = new Set(["messageId"]);

// The open seat sockets, by their keys: one holds a seat at a time.
const sockets = new Map<string, GroupSocket>();

/** Closes the account's seat sockets in the room, as its person left the talk. */
export function leaveSeats(chatId: number, account: string): void {
  for (const [key, socket] of sockets) if (key.startsWith(`${chatId}:${account}:`)) socket.leaveSeat();
}

/** Closes the guest's seat sockets of a link, as the guest left. */
export function leaveGuestSeat(token: string, seat: number): void {
  sockets.get(guestKey(token, seat))?.leaveSeat();
}

const guestKey = (token: string, seat: number): string => `guest:${createHash("sha256").update(token).digest("hex")}:${seat}`;

export abstract class GroupSocket extends LiveSocket {
  protected seated: Seated | null = null;
  protected seat = 0;
  private listening: WebSocket | null = null;
  private muted = false;
  // Whether the browser says its sound carries a voice.
  private voiced = false;
  private shown = "";
  private standing = "";
  // Whether words so far of this seat show at the others.
  private saying = false;
  // Until when the others' sound is not sent to this browser.
  private slowUntil = 0;
  // The sample of this switching on that the socket's first one is.
  private at = 0;
  private since = "";

  constructor(peer: LivePeer) {
    super(peer);
  }

  /** Who asks for a seat; null where the socket was shut for them. */
  protected abstract admit(request: LiveUpgrade): Promise<Seated | null>;
  /** The person seated, or seated again; null where the receiver refuses. */
  protected abstract join(): Promise<SeatJoined | null>;
  /** The seat's own path at the receiver. */
  protected abstract seatPath(): string;
  /** What goes with every call on the seat. */
  protected abstract seatHeaders(): Record<string, string>;
  /** What a call on the seat's body says of who asks, beside what it asks. */
  protected abstract asked(): Record<string, unknown>;
  /** The query the seat's sound socket is opened with. */
  protected abstract soundQuery(): string;
  /** The names of the supervisors the person brought; the first one's hearing is theirs. */
  protected abstract brought(groupTalk: GroupTalk): string[];

  protected override async start(request: LiveUpgrade): Promise<void> {
    const asked = new URL(request.url, "http://console.invalid");
    const since = asked.searchParams.get("since") ?? "";
    const at = asked.searchParams.get("at") ?? "";

    if (!/^\d{1,14}$/.test(since)) return this.shut(UNAUTHORIZED, "unauthorized");

    this.at = /^\d{1,12}$/.test(at) ? Number(at) : 0;
    this.since = since;
    this.leaving = asked.searchParams.get("leaving") === "1";
    this.base = Number(since) * SAMPLES_PER_MS + this.at;

    const seated = await this.admit(request);

    if (seated === null) return;
    if (!(await attachmentsStand())) return this.shut(TRY_AGAIN, "the attached services are not known yet");
    if (unitAt(SPEECH_SLOT) === null) return this.fail("unavailable", UNAUTHORIZED);

    this.seated = seated;
    if (this.over || this.refusedAsReplaced(String(seated.account), seated.key)) return;

    let joined: SeatJoined | null = null;
    let ears: Ears | null = null;

    try {
      await joinTalk(seated.key);
      joined = await this.join();
      if (joined !== null) ears = await seatEars(this.brought(joined.groupTalk), seated.account, { silenceMs: joined.silenceMs, patienceMs: joined.patienceMs });
    } finally {
      if (ears === null) leaveTalk(seated.key);
    }

    if (joined === null || ears === null) return this.fail("unavailable", UNAUTHORIZED);

    this.seat = joined.seat;

    // A socket already gone, or kept for a talk's last words beside a standing one, takes over no seat.
    if (!this.over && !(this.leaving && sockets.has(seated.key)) && !this.replacedSince(seated)) {
      const before = sockets.get(seated.key);

      sockets.set(seated.key, this);
      before?.replaced();
    }

    this.tell({ type: "seat", seat: joined.seat, groupTalk: joined.groupTalk });
    this.note(joined.groupTalk);

    const talk: Talk = { chatId: seated.chatId, agent: ears, account: String(seated.account), name: seated.name, since: Number(since), talk: joined.talk, heard: joined.names, betweenLinesMs: joined.betweenLinesMs };

    // Seated muted, what came before that was known is heard by nobody either.
    const kept = this.muted ? Math.max(joined.kept ?? 0, this.base! + this.heardBytes / 2) : joined.kept;

    await this.carry(seated.key, talk, { ...joined, kept });
    if (!this.over) this.listen();
  }

  protected override loggedAs(): string {
    return this.seated === null ? "group talk not seated" : `group talk in room ${this.seated.chatId}, seat ${this.seat}`;
  }

  /** Muted, a seat is heard by nobody: neither the others nor the hearing get its sound. */
  override message(data: string | Uint8Array): void {
    if (this.over) return;

    if (typeof data === "string") {
      // The receiver plays the supervisors' lines itself, so of the browser's words only its beat, its leaving, what it
      // says of its connection and its road are heeded.
      const { type, on } = wordOf(data);

      if (type === "voiced") this.voiced = on === true;
      else if (type === "beat" || type === "leaving" || type === "udp" || type === "road") super.message(data);

      return;
    }

    if (this.muted) return super.message(new Uint8Array(data.byteLength));

    // Sound sent again, which a kept part already holds, is not played to the others a second time.
    if (this.heardBytes >= this.hushed) this.share(data);
    super.message(data);
  }

  override async close(code?: number): Promise<void> {
    if (this.seated !== null && sockets.get(this.seated.key) === this) sockets.delete(this.seated.key);
    this.listening?.close();
    await super.close(code);
  }

  // This seat's words reach its own browser as every other seat's do, so they are not told here.
  protected override partial(text: string): void {
    this.sayWords(text);
  }

  protected override wordsSettled(): void {
    if (this.saying) this.sayWords("");
  }

  private sayWords(words: string): void {
    if (this.listening?.readyState !== WebSocket.OPEN) return;

    this.saying = words !== "";
    this.listening.send(JSON.stringify({ words }));
  }

  protected override resumed(): boolean {
    return this.at > 0;
  }

  /** A seat's connection is the receiver's to answer, over the seat's own socket there. */
  protected override connecting(word: Exclude<UdpWord, { udp: "failed" }>): void {
    if (this.listening?.readyState !== WebSocket.OPEN) return;

    if (word.udp === "off") this.listening.send(JSON.stringify({ udp: "off" }));
    else if (word.udp === "offer" && typeof word.sdp === "string") this.listening.send(JSON.stringify({ udp: "offer", sdp: word.sdp }));
  }

  /** One switching on of the talk: a person who left and joins again talks anew. */
  protected override talkName(key: string): string | null {
    return `${key}:${this.since}`;
  }

  private replacedSince({ account, key }: Seated): boolean {
    return !this.leaving && replacedBy(String(account), this.talkName(key) ?? "") !== null;
  }

  replaced(): void {
    this.fail("replaced", SEAT_REPLACED);
  }

  leaveSeat(): void {
    this.shut(1000, "left");
  }

  protected override renew(): void {
    this.renewOnce(() => this.refresh());
  }

  protected override async reopen(talk: Talk): Promise<void> {
    if (this.over) return;

    const joined = await this.join();

    if (joined === null) return this.ended();

    this.seat = joined.seat;
    this.reopened(talk, joined);
    this.show(joined.groupTalk);
  }

  protected override async letTalkGo(_talk: Talk, lost: boolean): Promise<void> {
    await receiverAt(this.seatPath(), "DELETE", JSON.stringify({ ...this.asked(), lost }), this.seatHeaders());
  }

  // The seat's web said to be still there, which answers the talk as it stands.
  private async refresh(): Promise<void> {
    try {
      const answer = await receiverAt(this.seatPath(), "PUT", JSON.stringify(this.asked()), this.seatHeaders());
      const said = (await answer.json().catch(() => null)) as { code?: unknown; groupTalk?: GroupTalk } | null;

      if (answer.ok && said?.groupTalk) return this.show(said.groupTalk);
      if (said?.code === "no-talk" && this.talk !== null) return await this.reopen(this.talk);
      if (answer.status === 404) return this.ended();

      console.warn(`room ${this.seated?.chatId}: a seat was not renewed: ${answer.status}`);
    } catch (error) {
      if (!(error instanceof ReceiverFailure)) throw error;

      console.warn(`room ${this.seated?.chatId}: a seat was not renewed: ${String(error)}`);
    }
  }

  private ended(): void {
    this.tell({ type: "ended" });
    this.shut(1000, "ended");
  }

  private note(groupTalk: GroupTalk): void {
    this.shown = JSON.stringify(groupTalk);
    this.muted = groupTalk.seats.find((one) => one.seat === this.seat)?.muted ?? false;
  }

  private show(groupTalk: GroupTalk): void {
    if (JSON.stringify(groupTalk) === this.shown) return;

    this.note(groupTalk);
    this.tell({ type: "group-talk", groupTalk });
  }

  private listen(): void {
    const unit = unitAt("RECEIVER");

    if (unit === null) return this.fail("unreachable", FAILED);

    const address = `${unit.address}${this.seatPath()}/sound`;
    const target = new URL(`${address}${this.soundQuery()}`);

    target.protocol = target.protocol === "https:" ? "wss:" : "ws:";
    openUpstream(target, new Headers({ ...unitHeaders(unit), ...this.seatHeaders() }), address, travel, {
      socket: (socket) => {
        socket.binaryType = "arraybuffer";
        this.listening = socket;
        if (this.over) socket.close();
      },
      // Asked rather than told unbidden, so that a console that knows no UDP is sent no word of it.
      open: (socket) => socket.send(JSON.stringify({ udp: "ask" })),
      message: (message) => this.fromSeats(message.data as ArrayBuffer | string),
      // A talk that ended closes its seats' sockets; any other close is a lost connection.
      close: () => {
        this.listening = null;
        if (!this.over) void this.refresh().then(() => this.fail("sound-lost", FAILED));
      }
    });
  }

  private fromSeats(data: ArrayBuffer | string): void {
    if (this.over) return;

    if (typeof data !== "string") {
      if (Date.now() >= this.slowUntil && this.peer.send(new Uint8Array(data)) === -1) this.slowUntil = Date.now() + SLOW_REST_MS;

      return;
    }

    const said = exactJson(data, EXACT) as SeatNote | UdpSaid;

    if ("udp" in said) return this.tell({ type: "udp", ...said });

    if ("voiced" in said) return this.tell({ type: "seat-voiced", ...(said.voiced as { seat: number; on: boolean }) });
    if ("messageId" in said) return this.tell({ ...said, type: "line-sound" });
    if ("words" in said) return this.tell({ type: "seat-words", seat: said.seat, text: said.words });
    if (!("seats" in said)) return;

    const { seats } = said;
    const standing = JSON.stringify(seats);
    const changed = this.standing !== "" && standing !== this.standing;

    this.standing = standing;
    this.muted = seats.find((one) => one.seat === this.seat)?.muted ?? this.muted;
    this.tell({ type: "standing", seats });
    // Someone came, went or was muted: the talk as this reader sees it is read at once.
    if (changed) this.renew();
  }

  private share(sound: Uint8Array): void {
    if (this.listening?.readyState !== WebSocket.OPEN) return;

    for (let from = 0; from + 1 < sound.byteLength; from += FRAME_BYTES) {
      const samples = sound.subarray(from, from + Math.min(FRAME_BYTES, (sound.byteLength - from) & ~1));
      const frame = Buffer.alloc(HEAD_BYTES + samples.byteLength);

      // The receiver writes the seat and the number itself, and keeps the number's voice bit.
      frame.writeUInt32LE(this.voiced ? VOICED_FRAME : 0, 4);
      frame.writeUInt32LE(SAMPLE_RATE, 8);
      frame.set(samples, HEAD_BYTES);
      this.listening.send(frame);
    }
  }
}

// A note on the receiver's seat socket.
type SeatNote = Omit<Extract<LiveSocketEvent, { type: "line-sound" }>, "type"> | Omit<Extract<LiveSocketEvent, { type: "standing" }>, "type"> | { seat: number; words: string };

// A word the browser sent, empty where it reads as none.
function wordOf(word: string): { type?: unknown; on?: unknown } {
  try {
    return (JSON.parse(word) as { type?: unknown; on?: unknown } | null) ?? {};
  } catch {
    return {};
  }
}

// The receiver's answer to a seating, null where it refuses and thrown where it does not serve.
async function seating(chatId: number, path: string, body: Record<string, unknown>, headers: Record<string, string> = {}): Promise<SeatJoined | null> {
  const answer = await receiverAt(path, "POST", JSON.stringify(body), headers);

  if (answer.ok) return (await answer.json()) as SeatJoined;

  const said = `${answer.status} ${await answer.text().catch(() => "")}`;

  if (answer.status >= 500) throw new ReceiverFailure(answer.status, `the receiver answered ${said}`);

  console.warn(`room ${chatId}: a seat was not taken: ${said}`);

  return null;
}

/** A person of the room's seat, by their sign-in. */
export class MemberSocket extends GroupSocket {
  private talkId = 0;

  protected override async admit(request: LiveUpgrade): Promise<Seated | null> {
    const asked = new URL(request.url, "http://console.invalid");
    const chatId = Number(/\/rooms\/(-?\d+)\/group-talk$/.exec(asked.pathname)?.[1] ?? NaN);
    const talk = asked.searchParams.get("talk") ?? "";
    const signed = await signedIn(request);

    if (signed === "unanswered") {
      this.shut(TRY_AGAIN, "the accounts do not answer");

      return null;
    }

    if (signed === null || !Number.isSafeInteger(chatId) || !/^\d{1,15}$/.test(talk) || !(await mayTalk(signed, chatId))) {
      this.shut(UNAUTHORIZED, "unauthorized");

      return null;
    }

    const speaker = await speakerOf(signed);

    this.talkId = Number(talk);

    return { chatId, account: Number(speaker.account), name: speaker.name, key: `${chatId}:${speaker.account}:group-${talk}` };
  }

  protected override async join(): Promise<SeatJoined | null> {
    const { chatId, account, name } = this.seated!;

    return await seating(chatId, `/rooms/${chatId}/group-talks/${this.talkId}/seats`, { account, name });
  }

  protected override seatPath(): string {
    return `/rooms/${this.seated!.chatId}/group-talks/${this.talkId}/seats/${this.seat}`;
  }

  protected override seatHeaders(): Record<string, string> {
    return {};
  }

  protected override asked(): Record<string, unknown> {
    return { account: this.seated!.account };
  }

  protected override soundQuery(): string {
    return `?account=${this.seated!.account}`;
  }

  protected override brought(groupTalk: GroupTalk): string[] {
    return groupTalk.seats.flatMap((one) => (one.mine && !one.out && typeof one.agentName === "string" ? [one.agentName] : []));
  }
}

/** A guest's seat, by the cookie the link's page was given as they sat. */
export class GuestSocket extends GroupSocket {
  private token = "";
  private secret = "";
  private name = "";

  protected override async admit(request: LiveUpgrade): Promise<Seated | null> {
    const path = new URL(request.url, "http://console.invalid").pathname;
    const token = /\/talk-links\/([^/]+)\/sound$/.exec(path)?.[1] ?? "";
    const held = TALK_TOKEN.test(token) ? guestSeatOf(cookiesOf(request.headers)) : null;
    const link = held === null ? null : await receiverAt(`/talk-links/${token}`, "GET");
    const said = link?.ok ? ((await link.json()) as { account: number; roomId: number }) : null;

    if (held === null || said === null) {
      if (link !== null && link.status >= 500) throw new ReceiverFailure(link.status, "the receiver does not serve");

      this.shut(UNAUTHORIZED, "unauthorized");

      return null;
    }

    this.token = token;
    this.secret = held.secret;
    this.name = held.name;

    return { chatId: said.roomId, account: said.account, name: held.name, key: guestKey(token, held.seat) };
  }

  protected override async join(): Promise<SeatJoined | null> {
    return await seating(this.seated!.chatId, `/talk-links/${this.token}/seats`, { name: this.name }, this.seatHeaders());
  }

  protected override seatPath(): string {
    return `/talk-links/${this.token}/seats/${this.seat}`;
  }

  protected override seatHeaders(): Record<string, string> {
    return { [SEAT_SECRET_HEADER]: this.secret };
  }

  protected override asked(): Record<string, unknown> {
    return {};
  }

  protected override soundQuery(): string {
    return "";
  }

  protected override brought(): string[] {
    return [];
  }

  // A guest holds no account: its link's is another person's.
  protected override talkName(): string | null {
    return null;
  }

  // A guest has its parts, rests and hearing on its own seat, and no other write.
  protected override routed(_talk: Talk, path: string): { path: string; headers: Record<string, string> } | null {
    const own = { "live-parts": "parts", "live-rests": "rests", "live-hearing": "hearing" }[path];

    return own === undefined ? null : { path: `${this.seatPath()}/${own}`, headers: this.seatHeaders() };
  }
}
