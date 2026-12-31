import { failureText } from "bmo-ui/app/domain/errors";
import { useIsland } from "bmo-ui/app/domain/island";

import { SEAT_REPLACED } from "#shared/live-talk";

import { SoundedLine } from "./group-talk-line";
import { groupMixer } from "./group-talk-sound";
import { leftWord, LiveLink, talkSocket } from "./live-link";
import { useLiveTalks } from "./live-talk-hold";
import { LIVE_WAITS, PER_MS } from "./live-sound";
import { faultOf } from "./live-microphone";
import { openTalkDevice, talkRoad } from "./live-talk-device";
import { takeMoveCode } from "./own-server";
import { VoiceMark } from "./voice-mark";
import { AS_SENT, gainOf, keptHearing, personOf } from "./talk-hearing";
import { appUrl } from "./urls";

import type { GroupMixer } from "./group-talk-sound";
import type { LinkDeps, TalkSocket } from "./live-link";
import type { TalkHold } from "./live-talk-hold";
import type { TalkEngine, TalkReport, TalkStart } from "./talk-desk";
import type { UdpSound } from "./udp-sound";
import { LIVE_CLOSING_MS } from "./live-talk";
import type { Hearing, HearingStore } from "./talk-hearing";
import type { EarHandlers, TalkEars } from "./live-talk";
import type { GroupSeat, GroupTalk, LiveSocketEvent, SoundRoad, UdpWord } from "#shared/live-talk";
import type { TalkLink } from "#shared/talk-link";
import type { Translate } from "#shared/wording";
import type { ExactMessageId } from "#shared/types";

// A person's seat in a talk of several as the browser holds it (docs/web.md, 「The talk of several」): who sits, who is
// speaking and muted, how each is heard here, and the socket that carries it, opened again where it breaks.

export interface GroupTalkState {
  stage: "off" | "joining" | "on" | "reconnecting";
  // Whether what is said may not be reaching the console's server.
  uneven: boolean;
  seat: number | null;
  talk: GroupTalk | null;
  // Which way this seat's sound travels.
  road: SoundRoad;
  // The seats marked as speaking: this one as its microphone is judged here, others as their voice is heard here, and
  // supervisors while a line of theirs sounds.
  speaking: ReadonlySet<number>;
  // What each seat is now saying, by seat, in the order they began.
  words: ReadonlyMap<number, SeatWords>;
  // Every supervisor's line told of as sounding, by its message.
  spoken: ReadonlyMap<ExactMessageId, SoundedLine>;
  // How the reader hears each seat shown so far, by its number.
  hearing: ReadonlyMap<number, Hearing>;
}

export interface SeatWords {
  text: string;
  // Whether a line of the seat's came since these words last changed.
  kept: boolean;
  // Whether the words were cleared, standing only until that line comes.
  ended: boolean;
}

export interface SeatChange {
  muted?: boolean;
  // Nobody is heard.
  deafened?: boolean;
  // A supervisor's seat taken out of the talk, or put back.
  removed?: boolean;
}

export interface Invitation {
  messageId: ExactMessageId;
  // The link posted where the room has an outside messenger.
  link: { linkId: number; token: string } | null;
}

/** What the console's server does for a seat; a guest's has no invitation and no link. */
export interface SeatRoad {
  socket: (talkId: number, since: number, at: number, leaving: boolean) => TalkSocket;
  change: (talkId: number, seat: number, change: SeatChange) => Promise<GroupTalk>;
  // `chosen`: the person pressed to leave, so the talk need not wait for them.
  leave: (talkId: number, seat: number, chosen: boolean) => Promise<unknown>;
  invite?: (talkId: number) => Promise<Invitation>;
  link?: (talkId: number) => Promise<{ linkId: number; token: string }>;
  unlink?: (talkId: number, linkId: number) => Promise<unknown>;
}

/** The talk a person asks to sit in, the seat where asking already gave one, and the road to it where it is not the
 * screen's own. */
export interface Seating {
  talkId: number;
  seat?: number;
  road?: SeatRoad;
  // The room of this server the seat is in, where asking for it told.
  chatId?: number;
}

export interface GroupDevice {
  ears: Pick<TalkEars, "close" | "speaking">;
  mixer: GroupMixer;
  // The seat's connection over UDP, which says its words by `say`.
  udp?: (say: (word: UdpWord) => void, stood: (up: boolean) => void) => UdpSound;
}

export interface GroupDeps extends Pick<LinkDeps, "after" | "every" | "now" | "page"> {
  open: (handlers: EarHandlers) => Promise<GroupDevice>;
  road: SeatRoad;
  kept: HearingStore;
  changed: (state: GroupTalkState) => void;
  // No seat or no microphone was had, the talk cannot be carried on, or something said was not kept.
  failed: (what: "seat" | "mic" | "lost" | "turn", error: unknown) => void;
}

const OFF: GroupTalkState = { stage: "off", uneven: false, road: "websocket", seat: null, talk: null, speaking: new Set(), words: new Map(), spoken: new Map(), hearing: new Map() };
// The longest cleared words stand while their line has not come.
const WORDS_LINGER_MS = 2_000;

// Sent as a seat is left just after it spoke, which ends the last part; longer than a hearing waits for more.
const CLOSING_SILENCE_MS = 5_000;
// How often what reaches the ear is looked at for the marks.
export const MARK_LOOK_MS = 30;

interface Sitting {
  talkId: number;
  seat: number | undefined;
  road: SeatRoad;
  // None while the device is being opened again.
  device: GroupDevice | null;
  link: LiveLink;
  calledOff: () => void;
}

// A seat left whose last words are still being cut into their part, which only an open socket keeps.
interface Closing {
  link: LiveLink;
  // The hearing is on the part, whose end closes the socket.
  heard: boolean;
  done: () => void;
  calledOff: () => void;
}

export class GroupTalkSession {
  private state = OFF;
  private sitting: Sitting | null = null;
  private udp: UdpSound | null = null;
  private closing: Closing | null = null;
  // Counts the joins and ends, so that what an earlier one still awaits is dropped.
  private run = 0;
  // The join the person left before it had a seat.
  private abandoned: { run: number; chosen: boolean } | null = null;
  // Counts the devices opened again, so that only the last one asked for is kept.
  private reopened = 0;
  // Whether a part of what is said here is being heard.
  private saying = false;
  // Whether the microphone was muted as the seat was deafened here.
  private mutedBefore: boolean | null = null;
  private voicedAt = -Infinity;
  private mark = new VoiceMark();
  private marked = false;
  // What the console's server was last told of the sound sent it.
  private told = false;
  // Whether a device's voice is heard, which the detector here does not tell from a person's.
  private background = false;
  // Whether others sound here, which asks more of a voice beginning.
  private loud = false;
  private readonly lines = new Set<number>();
  private readonly spoken = new Map<ExactMessageId, SoundedLine>();

  constructor(private readonly deps: GroupDeps) {}

  /** Sits in the talk `seating` answers; nothing while a seat is already held or being taken. */
  async join(seating: () => Promise<Seating>): Promise<void> {
    if (this.state.stage !== "off") return;

    // The same seat is taken again, so the earlier socket goes without giving it up.
    this.shutClosing();

    const run = ++this.run;

    this.show({ stage: "joining" });

    // Asked first and within the press: a phone allows sound and microphone from a press alone.
    const opening = this.deps.open(this.handlers(run, this.reopened));

    // Awaited once the seat is answered.
    opening.catch(() => {});

    let asked: Seating | null = null;
    let device: GroupDevice;

    try {
      asked = await seating();
      device = await opening;
    } catch (error) {
      void opening.then(shut, () => {});
      if (run !== this.run) return this.giveBack(run, asked);
      if (asked?.seat !== undefined) this.giveUp(asked.road ?? this.deps.road, asked.talkId, asked.seat, false);

      this.drop();
      this.deps.failed(asked === null ? "seat" : "mic", error);

      return;
    }

    if (run !== this.run) {
      shut(device);

      return this.giveBack(run, asked);
    }

    const road = asked.road ?? this.deps.road;

    const link = this.linked(run, road, asked.talkId);

    this.sitting = { talkId: asked.talkId, seat: asked.seat, road, device, link, calledOff: this.deps.every(MARK_LOOK_MS, () => this.look()) };
    this.udp = device.udp?.((word) => link.wordNow({ type: "udp", ...word }), (up) => this.roadIs(link, up ? "udp" : "websocket")) ?? null;
    this.level();
  }

  private roadIs(link: LiveLink, road: SoundRoad): void {
    link.wordNow({ type: "road", road });
    this.show({ road });
  }

  /** Gives the seat up, once what was just said is kept. */
  leave(chosen: boolean): void {
    const { sitting, state } = this;
    const seat = state.seat ?? sitting?.seat;
    const muted = state.talk?.seats.find((one) => one.seat === seat)?.muted === true;
    const speaking = !muted && (this.saying || this.deps.now() - this.voicedAt < LIVE_WAITS.patienceMs);
    const heard = this.saying && this.deps.now() - this.voicedAt >= LIVE_WAITS.silenceMs;
    const told = this.told;

    if (sitting === null && state.stage === "joining") this.abandoned = { run: this.run, chosen };

    this.release();

    if (sitting === null) return;

    const done = (): void => {
      sitting.link.close();
      if (seat !== undefined) this.giveUp(sitting.road, sitting.talkId, seat, chosen);
    };

    if (!speaking) return done();

    this.closing = { link: sitting.link, heard, done, calledOff: this.deps.after(LIVE_CLOSING_MS, () => this.closed(sitting.link)) };
    sitting.link.leave();
    if (told) sitting.link.word({ type: "voiced", on: false });
    sitting.link.sound(new Int16Array(CLOSING_SILENCE_MS * PER_MS));
  }

  /** Ends the talk on this screen alone, the seat staying its person's. */
  drop(): void {
    const { sitting } = this;

    this.shutClosing();
    this.release();
    sitting?.link.close();
  }

  /** Lets the microphone and the sound go and opens them again, as another device was chosen; the seat and its socket
   * stay. Nothing while no seat is held. */
  async reopen(): Promise<void> {
    const sitting = this.sitting;

    if (sitting === null) return;

    const run = this.run;
    const turn = ++this.reopened;

    if (sitting.device !== null) shut(sitting.device);
    sitting.device = null;
    // What the old microphone last heard is not a voice of the new one.
    this.mark = new VoiceMark();
    this.marked = false;
    this.look();

    let device: GroupDevice;

    try {
      // Asked within the press, as a join is.
      device = await this.deps.open(this.handlers(run, turn));
    } catch (error) {
      if (run !== this.run || turn !== this.reopened) return;

      this.leave(false);
      this.deps.failed("mic", error);

      return;
    }

    if (run !== this.run || turn !== this.reopened) return shut(device);

    sitting.device = device;
    // The new detector is told of the others as the old one was.
    device.ears.speaking(this.loud);
    this.level();
  }

  async change(seat: number, change: SeatChange): Promise<void> {
    const run = this.run;
    const { road, talkId } = this.seated();
    const own = this.ownSeat();
    // Whoever opens the microphone while deafened is in the talk again.
    const undeafening = change.muted === false && own?.seat === seat && own.deafened === true;
    const talk = await road.change(talkId, seat, undeafening ? { ...change, deafened: false } : change);

    if (run !== this.run) return;

    this.show({ talk });
    this.look();
  }

  /** Sets how the reader alone hears a seat. */
  hear(seat: number, change: Partial<Hearing>): void {
    const shown = this.state.talk?.seats.find((one) => one.seat === seat);

    if (shown === undefined) return;

    const hearing = { ...(this.state.hearing.get(seat) ?? AS_SENT), ...change };

    this.deps.kept.keep(personOf(shown), hearing);
    this.show({ hearing: new Map(this.state.hearing).set(seat, hearing) });
  }

  /** Stops the reader hearing anybody, their microphone muted with it, and undoes that. */
  async deafen(on: boolean): Promise<void> {
    const own = this.ownSeat();

    if (own === undefined || (own.deafened === true) === on) return;

    if (on) this.mutedBefore = own.muted;

    // With nothing remembered the microphone stays muted: it is not opened unasked.
    await this.change(own.seat, on ? { muted: true, deafened: true } : { muted: this.mutedBefore ?? true, deafened: false });
  }

  async invite(): Promise<Invitation> {
    const { road, talkId } = this.seated();

    return await road.invite!(talkId);
  }

  async link(): Promise<{ linkId: number; token: string }> {
    const { road, talkId } = this.seated();

    return await road.link!(talkId);
  }

  async unlink(linkId: number): Promise<void> {
    const { road, talkId } = this.seated();

    await road.unlink!(talkId, linkId);
  }

  /** A line of the seat's now stands among the room's, which takes the place of its cleared words. */
  lineKept(seat: number): void {
    const said = this.state.words.get(seat);

    if (said !== undefined) this.keepWords(seat, said.ended ? null : { ...said, kept: true });
  }

  private wordsSaid(seat: number, text: string): void {
    if (text !== "") return this.keepWords(seat, { text, kept: false, ended: false });

    const said = this.state.words.get(seat);

    if (said === undefined || said.ended) return;
    if (said.kept) return this.keepWords(seat, null);

    const ended = { ...said, ended: true };

    this.keepWords(seat, ended);
    this.deps.after(WORDS_LINGER_MS, () => {
      if (this.state.words.get(seat) === ended) this.keepWords(seat, null);
    });
  }

  private keepWords(seat: number, said: SeatWords | null): void {
    const words = new Map(this.state.words);

    if (said === null) words.delete(seat);
    else words.set(seat, said);

    this.show({ words });
  }

  private seated(): Sitting {
    if (this.sitting === null) throw new Error("no seat of a talk is held");

    return this.sitting;
  }

  private ownSeat(): GroupSeat | undefined {
    return this.state.talk?.seats.find((one) => one.seat === this.state.seat);
  }

  private deafened(): boolean {
    return this.ownSeat()?.deafened === true;
  }

  // The seat an abandoned join was given all the same, unless another join wants it now.
  private giveBack(run: number, asked: Seating | null): void {
    if (this.abandoned?.run === run && this.state.stage === "off" && asked?.seat !== undefined) this.giveUp(asked.road ?? this.deps.road, asked.talkId, asked.seat, this.abandoned.chosen);
  }

  private giveUp(road: SeatRoad, talkId: number, seat: number, chosen: boolean): void {
    void road.leave(talkId, seat, chosen).catch(warn);
  }

  private closed(link: LiveLink): void {
    const closing = this.closing;

    if (closing?.link !== link) return;

    this.closing = null;
    closing.calledOff();
    closing.done();
  }

  private shutClosing(): void {
    this.closing?.calledOff();
    this.closing?.link.close();
    this.closing = null;
  }

  private handlers(run: number, turn: number): EarHandlers {
    const current = (): boolean => run === this.run && turn === this.reopened;

    return {
      frame: (samples, voiced, sure) => {
        if (!current() || this.sitting === null) return;
        if (voiced) this.voicedAt = this.deps.now();

        this.marked = this.mark.hear(samples.length, sure, voiced);
        // Said ahead of the frame it is first true of.
        this.look();
        this.sitting.link.sound(samples);
      },
      started: () => {},
      stalled: () => {},
      failed: (error) => {
        if (!current()) return;

        this.leave(false);
        this.deps.failed("mic", error);
      }
    };
  }

  private linked(run: number, road: SeatRoad, talkId: number): LiveLink {
    const since = this.deps.now();
    const link: LiveLink = new LiveLink({
      socket: (at, leaving) => road.socket(talkId, since, at, leaving),
      after: this.deps.after,
      every: this.deps.every,
      now: this.deps.now,
      page: this.deps.page,
      heard: (data) => {
        if (run === this.run) this.sitting?.device?.mixer.frame(data);
      },
      event: (event) => {
        if (run === this.run) this.event(event);
        else this.closingEvent(link, event);
      },
      uneven: (uneven) => {
        if (run === this.run) this.show({ uneven });
      },
      broke: () => {
        if (run !== this.run) return;

        this.saying = false;
        this.background = false;
        // The next socket knows of no voice.
        this.told = false;
        this.lines.clear();
        for (const line of this.spoken.values()) line.hold();
        this.show({ stage: "reconnecting", speaking: new Set(), words: new Map(), spoken: new Map(this.spoken) });
      },
      lost: (code) => {
        if (run !== this.run) return this.closed(link);

        this.drop();
        this.deps.failed("lost", code ?? "lost");
      }
    });

    return link;
  }

  private closingEvent(link: LiveLink, event: LiveSocketEvent): void {
    const closing = this.closing;

    if (closing?.link !== link || event.type !== "speaking") return;

    if (event.on) closing.heard = true;
    else if (closing.heard) this.closed(link);
  }

  private event(event: LiveSocketEvent): void {
    const run = this.run;

    this.take(event);
    if (run === this.run) this.look();
  }

  private take(event: LiveSocketEvent): void {
    switch (event.type) {
      case "ready":
        return this.show({ stage: "on" });
      case "seat":
        return this.show({ seat: event.seat, talk: event.groupTalk });
      case "group-talk":
        return this.show({ talk: event.groupTalk });
      case "speaking":
        this.saying = event.on;

        return;
      case "background":
        this.background = event.on;

        return;
      case "standing": {
        const standing = new Map(event.seats.map((one) => [one.seat, one]));

        for (const { seat } of this.state.talk?.seats ?? []) if (!standing.has(seat)) this.sitting?.device?.mixer.drop(seat);
        for (const [seat, { muted }] of standing) if (muted) this.sitting?.device?.mixer.voiced(seat, false);
        // A server that dropped mid-line never says its line stopped.
        for (const seat of this.lines) if (!standing.has(seat)) this.lines.delete(seat);
        for (const line of this.spoken.values()) if (!standing.has(line.seat)) line.cut();

        return this.show({
          spoken: new Map(this.spoken),
          talk: this.state.talk && { ...this.state.talk, seats: this.state.talk.seats.map((one) => standingAs(one, standing.get(one.seat))) },
          words: new Map([...this.state.words].filter(([seat]) => standing.has(seat)))
        });
      }
      case "seat-words":
        return this.wordsSaid(event.seat, event.text);
      case "seat-voiced":
        return this.sitting?.device?.mixer.voiced(event.seat, event.on);
      case "line-sound":
        if (event.on) {
          this.lines.add(event.seat);
          this.sitting?.device?.mixer.wake();
        } else this.lines.delete(event.seat);

        return this.lineTold(event);
      case "ended":
        return this.drop();
      case "udp":
        return event.udp === "ready" ? this.udp?.start(event.stun) : this.udp?.told(event);
      case "failed":
        // With no `to` the socket closes next, which the link sees to.
        if (event.to !== undefined) this.deps.failed("turn", event.code);
    }
  }

  // A place told again changes nothing published: the line itself is read for it.
  private lineTold(event: Extract<LiveSocketEvent, { type: "line-sound" }>): void {
    if (event.messageId === null) return;

    const held = this.spoken.get(event.messageId);
    const line = held ?? new SoundedLine(event.seat, this.deps.now);
    const sounded = line.sounding;

    // A seat says one line at a time.
    if (event.on) for (const other of this.spoken.values()) if (other !== line && other.seat === event.seat && other.unended) other.cut();

    line.told(event);
    this.spoken.set(event.messageId, line);

    if (held === undefined || sounded !== line.sounding || !event.on) this.show({ spoken: new Map(this.spoken) });
  }

  // Brings what the console's server is told, what the detector asks and the marks up to what holds now.
  private look(): void {
    const { sitting, state } = this;

    if (sitting === null) return;

    const on = state.stage === "on";
    const muted = state.talk?.seats.find((one) => one.seat === state.seat)?.muted === true;
    const voiced = on && this.marked && !muted && (!this.background || this.saying);

    // Nothing is queued for a socket not standing, which would mark sound sent again.
    if (on && voiced !== this.told) {
      this.told = voiced;
      sitting.link.word({ type: "voiced", on: voiced });
    }

    const loud = (sitting.device?.mixer.loud() ?? false) || this.lines.size > 0;

    // Kept while no device is open, for the next one to be told.
    if (sitting.device !== null && loud !== this.loud) {
      this.loud = loud;
      sitting.device.ears.speaking(loud);
    }

    if (!on) return;

    const speaking = new Set([...(sitting.device?.mixer.speaking() ?? []), ...this.lines]);

    if (this.told && state.seat !== null) speaking.add(state.seat);
    if (speaking.size !== state.speaking.size || [...speaking].some((seat) => !state.speaking.has(seat))) this.show({ speaking });
  }

  // The microphone and the sound let go and the screen told; the socket is its caller's.
  private release(): void {
    const sitting = this.sitting;

    this.run++;
    this.sitting = null;
    this.udp?.close();
    this.udp = null;
    this.saying = false;
    this.mutedBefore = null;
    this.voicedAt = -Infinity;
    this.mark = new VoiceMark();
    this.marked = false;
    this.told = false;
    this.background = false;
    this.loud = false;
    this.lines.clear();
    this.spoken.clear();
    sitting?.calledOff();
    if (sitting?.device) shut(sitting.device);

    this.show(OFF);
  }

  private show(part: Partial<GroupTalkState>): void {
    this.state = { ...this.state, ...part };
    if (part.talk) this.state = { ...this.state, hearing: this.hearingOf(part.talk) };
    if (part.talk || part.hearing) this.level();
    this.udp?.mute(this.state.talk?.seats.find((one) => one.seat === this.state.seat)?.muted === true);

    this.deps.changed(this.state);
  }

  // A seat's kept choice is read as it first shows; from then its number tells it from another of the same name.
  private hearingOf(talk: GroupTalk): ReadonlyMap<number, Hearing> {
    const hearing = new Map(this.state.hearing);

    for (const seat of talk.seats) if (!hearing.has(seat.seat)) hearing.set(seat.seat, this.deps.kept.read(personOf(seat)));

    return hearing;
  }

  private level(): void {
    const deafened = this.deafened();

    // Silenced whole too, so that a seat not listed yet is not heard either.
    this.sitting?.device?.mixer.silence(deafened);
    for (const [seat, hearing] of this.state.hearing) this.sitting?.device?.mixer.level(seat, gainOf(hearing, deafened));
    // What comes over UDP is played past the mixer, so it is set the same.
    this.udp?.levels((seat) => gainOf((seat === undefined ? undefined : this.state.hearing.get(seat)) ?? AS_SENT, deafened));
  }
}

type Standing = Extract<LiveSocketEvent, { type: "standing" }>["seats"][number];

const standingAs = (seat: GroupSeat, now: Standing | undefined): GroupSeat =>
  now === undefined
    ? seat
    : { ...seat, muted: now.muted, unable: now.unable === true, ...(now.deafened !== undefined && { deafened: now.deafened }) };

function shut(device: GroupDevice): void {
  device.ears.close();
  device.mixer.close();
}

const warn = (error: unknown): void => console.warn("talk of several:", error);

function socketAt(path: string): TalkSocket {
  const url = new URL(appUrl(path), location.href);

  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

  return talkSocket(url.href);
}

const seatOf = ({ seat, groupTalk }: { seat: number; groupTalk: GroupTalk }): Seating => ({ talkId: groupTalk.talkId, seat });

/** A talk opened in the room, its opener seated. */
export const openedTalk = (chatId: number) => async (): Promise<Seating> => seatOf(await $fetch(appUrl(`/api/rooms/${chatId}/group-talks`), { method: "POST" }));

/** An invitation taken up. */
export const acceptedTalk = (chatId: number, messageId: ExactMessageId) => async (): Promise<Seating> => seatOf(await $fetch(appUrl(`/api/rooms/${chatId}/group-talks/invites/${messageId}`), { method: "POST" }));

/** The talk already open in the room, whose socket takes the seat itself. */
export const runningTalk = (talkId: number) => async (): Promise<Seating> => ({ talkId });

/** A seat taken by a talk link: a person of the room sits by their own account, anyone else as a guest. */
export const linkedTalk = (token: string, name: string) => async (): Promise<Seating> => {
  const sat = await $fetch<{ seat: number; groupTalk: GroupTalk } & ({ as: "guest" } | { as: "member"; chatId: number })>(appUrl(`/api/talk-links/${token}/seats`), { method: "POST", body: { name } });

  return { ...seatOf(sat), ...(sat.as === "member" && { road: memberRoad(sat.chatId), chatId: sat.chatId }) };
};

/** Another server's talk joined by the code its link gave, over the room this server holds it in. */
export const movedTalk = (code: string) => async (): Promise<Seating> => {
  const sat = await $fetch<{ chatId: number; seat: number; groupTalk: GroupTalk }>(appUrl("/api/rooms/live-join"), { method: "POST", body: { code } });

  return { ...seatOf(sat), road: memberRoad(sat.chatId), chatId: sat.chatId };
};

/** Another server's talk joined by its link: the code is taken from that server only as the seat is asked for. */
export const linkMovedTalk = (link: TalkLink, unreadable: string) => async (): Promise<Seating> => {
  const taken = await takeMoveCode(link);

  if (taken.state === "taken") return movedTalk(taken.code)();
  if (taken.state === "unanswered") throw new Error("the link's server did not answer");

  // Shaped as a refusal of this console's server, whose sentence the failure shows.
  throw Object.assign(new Error("no moving code was had"), { data: { message: taken.state === "refused" ? taken.sentence : unreadable } });
};

/** The road of a signed-in person of the room. */
export function memberRoad(chatId: number): SeatRoad {
  const talks = `/api/rooms/${chatId}/group-talks`;

  return {
    socket: (talkId, since, at, leaving) => socketAt(`/api/rooms/${chatId}/group-talk?talk=${talkId}&since=${since}&at=${at}${leftWord(leaving)}`),
    change: async (talkId, seat, change) => (await $fetch<{ groupTalk: GroupTalk }>(appUrl(`${talks}/${talkId}/seats/${seat}`), { method: "PUT", body: change })).groupTalk,
    // Kept alive past a page being left.
    leave: (talkId, seat, chosen) => $fetch(appUrl(`${talks}/${talkId}/seats/${seat}`), { method: "DELETE", body: { chosen }, keepalive: true }),
    invite: (talkId) => $fetch<Invitation>(appUrl(`${talks}/${talkId}/invites`), { method: "POST" }),
    link: (talkId) => $fetch<{ linkId: number; token: string }>(appUrl(`${talks}/${talkId}/links`), { method: "POST" }),
    unlink: (talkId, linkId) => $fetch(appUrl(`${talks}/${talkId}/links/${linkId}`), { method: "DELETE" })
  };
}

/** The road of a guest of a talk link, whose seat the link's cookie holds. */
export function guestRoad(token: string): SeatRoad {
  const link = `/api/talk-links/${token}`;

  return {
    socket: (_talkId, since, at, leaving) => socketAt(`${link}/sound?since=${since}&at=${at}${leftWord(leaving)}`),
    change: async (_talkId, _seat, change) => (await $fetch<{ groupTalk: GroupTalk }>(appUrl(`${link}/seat`), { method: "PUT", body: change })).groupTalk,
    leave: () => $fetch(appUrl(`${link}/seat`), { method: "DELETE", keepalive: true })
  };
}

// The console's engine of a talk of several, its room or link handed in as each talk starts.
export function useGroupTalk(t: Translate): TalkEngine<"group"> {
  const island = useIsland(t);
  const { user } = useUserSession();
  const kept = keptHearing(() => user.value?.id ?? null);

  // The room or link last sat in. Kept while off, so that what was just said there is still saved to it.
  interface Place {
    key: string;
    session: GroupTalkSession;
    state: GroupTalkState;
    chatId: number | null;
    report: TalkReport<"group">;
  }

  let place: Place | null = null;
  let hold: { chatId: number; handle: TalkHold } | null = null;

  const noticeOf = (chatId: number | null): string => `group-talk:${chatId ?? "link"}`;

  function release(): void {
    hold?.handle.off();
    hold = null;
  }

  // A browser talks once: a seat in a room is said to its other pages, a guest's by a link is not.
  function keepHold(at: Place): void {
    // A seat answered late is a place already left, whose end must not let the next one's hold go.
    if (place !== at) return;
    if (at.chatId === null || at.state.stage === "off") return release();

    if (hold?.chatId !== at.chatId) {
      release();
      hold = { chatId: at.chatId, handle: useLiveTalks().hold(at.chatId, () => at.session.drop()) };
    }

    hold.handle.on();
  }

  function placeOf(key: string, road: SeatRoad, chatId: number | null, report: TalkReport<"group">, outside: boolean): Place {
    const session = new GroupTalkSession({
      async open(handlers) {
        const sound = at.chatId === null ? () => {} : talkRoad(at.chatId).report;
        const opened = await openTalkDevice(handlers, appUrl("/live-talk/"), sound, undefined, undefined, { echoCancelled: true });

        // The lines' player of a talk with one is not used here: every seat's sound goes through the mixer.
        opened.speaker.close();

        return { ears: opened.ears, mixer: groupMixer(opened.seatOutput, opened.wakeSound), udp: opened.seatSound };
      },
      road,
      kept,
      now: Date.now,
      after: (ms, run) => {
        const timer = setTimeout(run, ms);

        return () => clearTimeout(timer);
      },
      every: (ms, run) => {
        const timer = setInterval(run, ms);

        return () => clearInterval(timer);
      },
      page: () => ({ hidden: document.hidden, offline: !navigator.onLine }),
      changed: (next) => {
        at.state = next;
        if (place !== at) return;

        at.report.state(next);
        if (next.stage !== "off") return;

        release();
        at.report.over();
      },
      failed: (what, error) => {
        console.warn("talk of several:", error);

        island.say({ key: noticeOf(at.chatId), tone: "error", title: failureWords(t, what, error, outside) });
      }
    });
    const at: Place = { key, session, state: OFF, chatId, report };

    return at;
  }

  function start(asked: TalkStart<"group">, report: TalkReport<"group">): void {
    const { seating, chatId } = asked;
    const key = seating.how === "link" ? `link:${seating.token}` : seating.how === "move" ? `move:${seating.code}` : seating.how === "move-link" ? `move-link:${seating.link.link}` : `room:${chatId}`;
    // A seat taken by a moving code answers its own road.
    const road = seating.how === "link" ? guestRoad(seating.token) : seating.how === "move" || seating.how === "move-link" ? guestRoad("") : memberRoad(chatId!);
    const outside = seating.how === "link" || seating.how === "move" || seating.how === "move-link";
    const at = place?.key === key ? place : placeOf(key, road, chatId, report, outside);

    at.report = report;
    place = at;
    island.settle(noticeOf(at.chatId));

    const seat =
      seating.how === "open" ? openedTalk(chatId!)
      : seating.how === "running" ? runningTalk(seating.talkId)
      : seating.how === "invite" ? acceptedTalk(chatId!, seating.messageId)
      : seating.how === "link" ? linkedTalk(seating.token, seating.name)
      : seating.how === "move" ? movedTalk(seating.code)
      : linkMovedTalk(seating.link, t("room.error.talk_move_unread"));

    // Not awaited: the session asks for the microphone before anything else.
    const joined = at.session.join(async () => {
      const sat = await seat();

      if (sat.chatId !== undefined && at.report === report) {
        at.chatId = sat.chatId;
        report.placed({ chatId: sat.chatId, returnTo: `/rooms/${sat.chatId}` });
        keepHold(at);
      }

      return sat;
    });

    keepHold(at);
    if (seating.how === "open" && seating.invite) void joined.then(() => (at.report === report && at.state.stage !== "off" ? invite() : undefined));
  }

  async function invite(): Promise<void> {
    const at = place;

    if (at === null) return;

    // The talk asked of, which may be over by the answer.
    const report = at.report;

    try {
      const made = await at.session.invite();

      if (made.link !== null) report.linked({ linkId: made.link.linkId, url: new URL(appUrl(`/talk/${made.link.token}`), location.href).href });

      island.say({ title: t("room.message.talk_invited"), tone: "success" });
    } catch (error) {
      void island.fail(error, t("room.error.talk_invite"));
    }
  }

  async function change(seat: number, next: SeatChange): Promise<void> {
    try {
      await place?.session.change(seat, next);
    } catch (error) {
      void island.fail(error, t("room.error.talk_change"));
    }
  }

  async function deafen(on: boolean): Promise<void> {
    try {
      await place?.session.deafen(on);
    } catch (error) {
      void island.fail(error, t("room.error.talk_change"));
    }
  }

  async function unlink(linkId: number): Promise<void> {
    const at = place;

    if (at === null) return;

    const report = at.report;

    try {
      await at.session.unlink(linkId);
      report.linked(null);
      island.say({ title: t("room.message.talk_link_closed"), tone: "success" });
    } catch (error) {
      void island.fail(error, t("room.error.talk_change"));
    }
  }

  onScopeDispose(() => {
    place?.session.leave(false);
    release();
    if (place !== null) island.settle(noticeOf(place.chatId));
  });

  return {
    start,
    end: (chosen) => place?.session.leave(chosen),
    acts: {
      change: (seat, next) => void change(seat, next),
      hear: (seat, hearing) => place?.session.hear(seat, hearing),
      deafen: (on) => void deafen(on),
      reopen: () => void place?.session.reopen(),
      invite: () => void invite(),
      unlink: (linkId) => void unlink(linkId),
      lineKept: (seat) => place?.session.lineKept(seat)
    }
  };
}

// Why a talk did not open, was lost or left something said unkept.
export function failureWords(t: Translate, what: "seat" | "mic" | "lost" | "turn", error: unknown, outside = false): string {
  if (what === "turn") return t("room.error.live_turn_failed");
  if (what === "lost") return t(error === "replaced" ? "room.error.talk_replaced" : error === "unavailable" ? "room.error.live_unavailable" : "room.error.talk_lost");
  if (what === "seat") return outside && unanswered(error) ? t("room.error.talk_join_unchecked") : failureText(error, t("room.error.live_unavailable"));

  return t(MICROPHONE_WORDS[faultOf(error)]);
}

// A failing server or no answer at all, whose words say nothing of the talk.
function unanswered(error: unknown): boolean {
  const { statusCode, data } = error as { statusCode?: number; data?: { message?: unknown } };

  return statusCode === undefined ? typeof data?.message !== "string" : statusCode >= 500;
}

const MICROPHONE_WORDS = {
  denied: "room.error.voice_denied",
  absent: "room.error.live_mic_absent",
  busy: "room.error.live_mic_busy",
  shut: "room.error.live_sound_shut",
  silent: "room.error.live_mic_silent",
  failed: "room.error.live_mic_failed"
} as const;
