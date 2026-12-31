import type { GroupTalkState, SeatChange } from "./group-talk-room";
import type { Hearing } from "./talk-hearing";
import type { TalkWaits } from "./live-sound";
import type { Captions, LiveState, LiveTimes, SaidMessage, TalkVoices } from "./live-talk";
import type { TalkTaps } from "./live-talk-device";
import type { SoundRoad } from "#shared/live-talk";
import type { TalkLink as ForeignTalkLink } from "#shared/talk-link";
import type { ExactMessageId } from "#shared/types";

// The one place that holds a live talk, outside the pages: an engine carries it, and screens subscribe and draw it.
// No Vue in the desk itself: a framed page calls the desk of the window framing it.

/** What the talk with one reports of itself. */
export interface SoloTalkState {
  state: LiveState;
  opening: boolean;
  uneven: boolean;
  // Whether the receiver says the talk cannot answer now.
  unable: boolean;
  road: SoundRoad;
  times: LiveTimes | null;
  captions: Captions;
  voices: TalkVoices;
  taps: TalkTaps | null;
  // Null where this device has no speaker to choose.
  speaker: boolean | null;
  volumeHint: boolean;
}

interface EngineStates {
  solo: SoloTalkState;
  group: GroupTalkState;
}

export type TalkKind = keyof EngineStates;

/** What a screen asks of the engine carrying its talk, beside ending it. A failure is said by the engine itself. */
interface EngineActs {
  solo: { toggleSpeaker(): void };
  group: {
    change(seat: number, change: SeatChange): void;
    hear(seat: number, hearing: Partial<Hearing>): void;
    deafen(on: boolean): void;
    reopen(): void;
    invite(): void;
    unlink(linkId: number): void;
    lineKept(seat: number): void;
  };
}

/** How a seat in a talk of several is asked for, as data the engine acts on. */
export type TalkSeating =
  // `invite`: the room's other people are invited once the opener is seated.
  | { how: "open"; invite: boolean }
  | { how: "running"; talkId: number }
  | { how: "invite"; messageId: ExactMessageId }
  | { how: "link"; token: string; name: string }
  | { how: "move"; code: string }
  // Another server's talk by its link, whose code is taken as the seat is asked for.
  | { how: "move-link"; link: ForeignTalkLink };

export interface TalkPlace {
  // Null on a talk link until its seat names a room.
  chatId: number | null;
  returnTo: string;
  name: string;
}

interface StartOf {
  solo: { waits: TalkWaits | undefined };
  group: { seating: TalkSeating };
}

// `since` is the `sentAt` the talk's lines follow: the last message standing as it was asked for, else that moment.
export type TalkStart<K extends TalkKind = TalkKind> = { [P in K]: TalkPlace & StartOf[P] & { kind: P; since: number | null } }[K];

export interface TalkLink {
  linkId: number;
  url: string;
}

export type Talk<K extends TalkKind = TalkKind> = {
  [P in K]: TalkPlace & {
    kind: P;
    since: number | null;
    // What a group talk was asked by, which never changes: a link's page knows its own talk by it.
    seating: P extends "group" ? TalkSeating : null;
    full: boolean;
    link: TalkLink | null;
    // Null until the engine first reports.
    engine: EngineStates[P] | null;
  };
}[K];

export interface TalkView {
  talk: Talk | null;
  // Whether a screen of the talk stands.
  attached: boolean;
}

/** What an engine tells of the one talk it was started for; unheard once that talk is over. */
export interface TalkReport<K extends TalkKind> {
  state(state: EngineStates[K]): void;
  placed(place: Partial<TalkPlace>): void;
  linked(link: TalkLink | null): void;
  // The talk ended by itself. An engine says so: a state reading off may only be between two openings.
  over(): void;
}

export interface TalkEngine<K extends TalkKind> {
  readonly acts: EngineActs[K];
  /** Called within the press that asked for the talk, so the microphone can be asked for at once. */
  start(talk: TalkStart<K>, report: TalkReport<K>): void;
  // `chosen`: its person ended it, and it did not go with a screen or a room.
  end(chosen: boolean): void;
}

interface Running {
  engine: TalkEngine<TalkKind>;
  talk: Talk;
}

export const NO_TALK: TalkView = { talk: null, attached: false };

export class TalkDesk {
  private readonly engines = new Map<TalkKind, TalkEngine<TalkKind>>();
  private running: Running | null = null;
  private screens = 0;
  private readonly listeners = new Set<(view: TalkView) => void>();

  /** Offers the engine of a kind; the answer takes it back, ending the talk it carries. */
  connect<K extends TalkKind>(kind: K, engine: TalkEngine<K>): () => void {
    // `as`: an engine is found by its kind alone, so it is only handed talks and reports of that kind.
    const offered = engine as TalkEngine<TalkKind>;

    this.engines.set(kind, offered);

    return () => {
      if (this.running?.engine === offered) this.end(false);
      if (this.engines.get(kind) === offered) this.engines.delete(kind);
    };
  }

  get talking(): boolean {
    return this.running !== null;
  }

  /** Starts a talk, ending the one standing. Synchronous, to stay within the press. */
  start(asked: TalkStart): void {
    const engine = this.engines.get(asked.kind);

    if (engine === undefined) throw new Error(`no engine carries a ${asked.kind} talk`);

    // A copy: what a framed page passed must outlive that page.
    const spec = structuredClone(asked);

    // Going to another room leaves the standing talk by choice; the same room may take its seat up again.
    const from = this.running?.talk.chatId ?? null;

    this.end(from !== null && spec.chatId !== null && from !== spec.chatId);

    const { chatId, returnTo, name, since } = spec;
    const shared = { chatId, returnTo, name, since, full: true, link: null, engine: null };
    const running: Running = { engine, talk: spec.kind === "group" ? { ...shared, kind: spec.kind, seating: spec.seating } : { ...shared, kind: spec.kind, seating: null } };

    this.running = running;
    this.publish();
    engine.start(spec, this.reportOf(running));
  }

  end(chosen: boolean): void {
    const running = this.running;

    if (running === null) return;

    // Gone first, so what the engine reports as it ends is unheard.
    this.running = null;
    this.publish();
    running.engine.end(chosen);
  }

  /** The acts of the engine carrying the standing talk; none while no talk of that kind stands. */
  acts<K extends TalkKind>(kind: K): EngineActs[K] | null {
    // `as`: the engine of a standing talk is the one its kind was found by.
    return this.running?.talk.kind === kind ? (this.running.engine.acts as EngineActs[K]) : null;
  }

  subscribe(listener: (view: TalkView) => void): () => void {
    this.listeners.add(listener);
    listener(this.view());

    return () => void this.listeners.delete(listener);
  }

  /** Says a screen of the talk stands, until the answer is called. */
  attach(): () => void {
    let attached = true;

    this.screens++;
    this.publish();

    return () => {
      if (!attached) return;

      attached = false;
      this.screens--;

      if (this.screens === 0 && this.running !== null) this.running.talk = { ...this.running.talk, full: false };

      this.publish();
    };
  }

  setFull(full: boolean): void {
    if (this.running !== null) this.amend(this.running, { full });
  }

  private view(): TalkView {
    return { talk: this.running?.talk ?? null, attached: this.screens > 0 };
  }

  private publish(): void {
    const view = this.view();

    for (const listener of this.listeners) listener(view);
  }

  private amend(running: Running, part: Partial<Talk>): void {
    if (this.running !== running) return;

    // `as`: a part never changes the talk's kind, and its engine reports that kind's state alone.
    running.talk = { ...running.talk, ...part } as Talk;
    this.publish();
  }

  private reportOf(running: Running): TalkReport<TalkKind> {
    return {
      state: (engine) => this.amend(running, { engine } as Partial<Talk>),
      placed: (place) => this.amend(running, place),
      linked: (link) => this.amend(running, { link }),
      over: () => {
        if (this.running !== running) return;

        this.running = null;
        this.publish();
      }
    };
  }
}

declare global {
  interface Window {
    bmoTalkDesk?: TalkDesk;
  }
}

export interface DeskWindow {
  readonly top: { bmoTalkDesk?: TalkDesk } | null;
  bmoTalkDesk?: TalkDesk;
}

/** The desk a window uses: the one it already has, else the top window's where that is a console of this origin,
 * else a new one of its own. */
export function deskOf(own: DeskWindow): TalkDesk {
  return own.bmoTalkDesk ?? topDesk(own) ?? (own.bmoTalkDesk = new TalkDesk());
}

/** Whether a press that starts a talk asks first: one stands at the desk, or on another page of the browser. */
export function asksFirst(standing: Talk | null, elsewhere: boolean): boolean {
  return standing !== null || elsewhere;
}

/** The messages a talk has read, a newer read of one taking its place. */
export function mergedSaid(held: readonly SaidMessage[], arriving: readonly SaidMessage[]): SaidMessage[] {
  const byId = new Map(held.map((message) => [message.messageId, message]));

  for (const message of arriving) byId.set(message.messageId, message);

  return [...byId.values()];
}

function topDesk(own: DeskWindow): TalkDesk | undefined {
  try {
    return own.top?.bmoTalkDesk;
  } catch (error) {
    // A top window of another origin refuses the read.
    if (error instanceof Error && error.name === "SecurityError") return undefined;

    throw error;
  }
}

/** The desk and its view as a ref, both let go with the calling scope. `attach` answers its own release, and `hosts`
 * says the desk is this document's own, whose engines it is to connect. */
export function useTalkDesk() {
  const view = shallowRef<TalkView>(NO_TALK);
  // A server render holds no talk, and shares no desk between requests.
  const desk = import.meta.client ? deskOf(window) : new TalkDesk();
  const releases = new Set<() => void>();
  let unsubscribe: (() => void) | null = null;
  let gone = false;

  function subscribe(): void {
    if (!gone) unsubscribe = desk.subscribe((next) => (view.value = next));
  }

  function attach(): () => void {
    const release = desk.attach();
    const once = (): void => {
      releases.delete(once);
      release();
    };

    releases.add(once);

    return once;
  }

  function letGo(): void {
    gone = true;
    unsubscribe?.();
    for (const release of releases) release();
  }

  if (import.meta.client) {
    // The server drew no talk, so a hydrating page takes the desk's only once mounted.
    if (useNuxtApp().isHydrating) onMounted(subscribe);
    else subscribe();

    // A frame taken away disposes no scope, and the desk above it would keep calling into it.
    const framed = desk !== window.bmoTalkDesk;

    if (framed) window.addEventListener("pagehide", letGo, { once: true });

    onScopeDispose(() => {
      if (framed) window.removeEventListener("pagehide", letGo);
      letGo();
    });
  }

  return { desk, view, attach, hosts: import.meta.client && desk === window.bmoTalkDesk };
}

/** A screen's side of the desk: `here` is the standing talk where it is this screen's, which then stands attached. */
export function useTalkScreen(mine: (talk: Talk) => boolean) {
  const { desk, view, attach } = useTalkDesk();
  const here = computed(() => (view.value.talk !== null && mine(view.value.talk) ? view.value.talk : null));
  let release: (() => void) | null = null;

  watch(
    () => here.value !== null,
    (stands) => {
      release?.();
      release = stands ? attach() : null;
    },
    { immediate: true }
  );

  return { desk, here, standing: computed(() => view.value.talk) };
}
