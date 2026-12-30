import { failureText } from "bmo-ui/app/domain/errors";
import { useIsland } from "bmo-ui/app/domain/island";

import { SEAT_REPLACED } from "#shared/live-talk";

import { groupMixer } from "./group-talk-sound";
import { LiveLink, talkSocket } from "./live-link";
import { useLiveTalks } from "./live-talk-hold";
import { faultOf } from "./live-microphone";
import { openTalkDevice, talkRoad } from "./live-talk-device";
import { appUrl } from "./urls";

import type { GroupMixer } from "./group-talk-sound";
import type { LinkDeps, TalkSocket } from "./live-link";
import type { EarHandlers, TalkEars } from "./live-talk";
import type { GroupSeat, GroupTalk, LiveSocketEvent } from "#shared/live-talk";
import type { Translate } from "#shared/wording";
import type { ExactMessageId } from "#shared/types";

// A person's seat in a talk of several as the browser holds it (docs/web.md, 「The talk of several」): who sits, who is
// speaking and muted, and the socket that carries it, opened again where it breaks.

export interface GroupTalkState {
  stage: "off" | "joining" | "on" | "reconnecting";
  // Whether what is said may not be reaching the console's server.
  uneven: boolean;
  seat: number | null;
  talk: GroupTalk | null;
  // The seats now heard: people as the receiver hears them, supervisors while a line of theirs sounds.
  speaking: ReadonlySet<number>;
}

export interface SeatChange {
  muted?: boolean;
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
  socket: (talkId: number, since: number, at: number) => TalkSocket;
  change: (talkId: number, seat: number, change: SeatChange) => Promise<GroupTalk>;
  leave: (talkId: number, seat: number) => Promise<unknown>;
  invite?: (talkId: number) => Promise<Invitation>;
  link?: (talkId: number) => Promise<{ linkId: number; token: string }>;
  unlink?: (talkId: number, linkId: number) => Promise<unknown>;
}

/** The talk a person asks to sit in, and the seat where asking already gave one. */
export interface Seating {
  talkId: number;
  seat?: number;
}

export interface GroupDevice {
  ears: Pick<TalkEars, "close">;
  mixer: GroupMixer;
}

export interface GroupDeps extends Pick<LinkDeps, "after" | "every" | "now" | "page"> {
  open: (handlers: EarHandlers) => Promise<GroupDevice>;
  road: SeatRoad;
  changed: (state: GroupTalkState) => void;
  // The talk cannot be carried on, or something said was not kept; `code` says why.
  failed: (what: "open" | "lost" | "turn", error: unknown) => void;
}

const OFF: GroupTalkState = { stage: "off", uneven: false, seat: null, talk: null, speaking: new Set() };

interface Sitting {
  talkId: number;
  device: GroupDevice;
  link: LiveLink;
}

export class GroupTalkSession {
  private state = OFF;
  private sitting: Sitting | null = null;
  // Counts the joins and leaves, so that what an earlier one still awaits is dropped.
  private run = 0;
  private people: number[] = [];
  private readonly lines = new Set<number>();

  constructor(private readonly deps: GroupDeps) {}

  /** Sits in the talk `seating` answers; nothing while a seat is already held or being taken. */
  async join(seating: () => Promise<Seating>): Promise<void> {
    if (this.state.stage !== "off") return;

    const run = ++this.run;

    this.show({ stage: "joining" });

    // Asked first and within the press: a phone allows sound and microphone from a press alone.
    const opening = this.deps.open(this.handlers(run));
    let asked: Seating | null = null;
    let device: GroupDevice;

    try {
      asked = await seating();
      device = await opening;
    } catch (error) {
      void opening.then(shut, () => {});
      if (asked?.seat !== undefined) void this.deps.road.leave(asked.talkId, asked.seat).catch(warn);
      if (run !== this.run) return;

      this.end();
      this.deps.failed("open", error);

      return;
    }

    if (run !== this.run) {
      if (asked.seat !== undefined) void this.deps.road.leave(asked.talkId, asked.seat).catch(warn);

      return shut(device);
    }

    this.sitting = { talkId: asked.talkId, device, link: this.linked(run, asked.talkId, device.mixer) };
  }

  /** Gives the seat up. */
  leave(): void {
    const { sitting, state } = this;

    this.end();

    if (sitting !== null && state.seat !== null) void this.deps.road.leave(sitting.talkId, state.seat).catch(warn);
  }

  async change(seat: number, change: SeatChange): Promise<void> {
    const run = this.run;
    const talk = await this.deps.road.change(this.seated(), seat, change);

    if (run === this.run) this.told(talk);
  }

  async invite(): Promise<Invitation> {
    return await this.deps.road.invite!(this.seated());
  }

  async link(): Promise<{ linkId: number; token: string }> {
    return await this.deps.road.link!(this.seated());
  }

  async unlink(linkId: number): Promise<void> {
    await this.deps.road.unlink!(this.seated(), linkId);
  }

  private seated(): number {
    if (this.sitting === null) throw new Error("no seat of a talk is held");

    return this.sitting.talkId;
  }

  private handlers(run: number): EarHandlers {
    return {
      frame: (samples) => {
        if (run === this.run) this.sitting?.link.sound(samples);
      },
      started: () => {},
      stalled: () => {},
      failed: (error) => {
        if (run !== this.run) return;

        this.leave();
        this.deps.failed("open", error);
      }
    };
  }

  private linked(run: number, talkId: number, mixer: GroupMixer): LiveLink {
    const since = this.deps.now();

    return new LiveLink({
      socket: (at) => this.deps.road.socket(talkId, since, at),
      after: this.deps.after,
      every: this.deps.every,
      now: this.deps.now,
      page: this.deps.page,
      heard: (data) => mixer.frame(data),
      event: (event) => {
        if (run === this.run) this.event(event, mixer);
      },
      uneven: (uneven) => {
        if (run === this.run) this.show({ uneven });
      },
      broke: () => {
        if (run !== this.run) return;

        this.people = [];
        this.lines.clear();
        this.show({ stage: "reconnecting", speaking: new Set() });
      },
      lost: (code) => {
        if (run !== this.run) return;

        this.end();
        this.deps.failed("lost", code ?? "lost");
      }
    });
  }

  private event(event: LiveSocketEvent, mixer: GroupMixer): void {
    switch (event.type) {
      case "ready":
        return this.show({ stage: "on" });
      case "seat":
        this.show({ seat: event.seat });

        return this.told(event.groupTalk);
      case "group-talk":
        return this.told(event.groupTalk);
      case "standing": {
        const muted = new Map(event.seats.map((one) => [one.seat, one.muted]));

        for (const { seat } of this.state.talk?.seats ?? []) if (!muted.has(seat)) mixer.drop(seat);

        this.people = event.speaking;

        return this.show({ talk: this.state.talk && { ...this.state.talk, seats: this.state.talk.seats.map((one) => mutedAs(one, muted.get(one.seat))) }, speaking: this.heard() });
      }
      case "line-sound":
        if (event.on) this.lines.add(event.seat);
        else this.lines.delete(event.seat);

        return this.show({ speaking: this.heard() });
      case "ended":
        return this.end();
      case "failed":
        // With no `to` the socket closes next, which the link sees to.
        if (event.to !== undefined) this.deps.failed("turn", event.code);
    }
  }

  private told(talk: GroupTalk): void {
    this.show({ talk });
  }

  private heard(): ReadonlySet<number> {
    return new Set([...this.people, ...this.lines]);
  }

  private end(): void {
    const sitting = this.sitting;

    this.run++;
    this.sitting = null;
    this.people = [];
    this.lines.clear();

    if (sitting !== null) {
      sitting.link.close();
      shut(sitting.device);
    }

    this.show(OFF);
  }

  private show(part: Partial<GroupTalkState>): void {
    this.state = { ...this.state, ...part };
    this.deps.changed(this.state);
  }
}

const mutedAs = (seat: GroupSeat, muted: boolean | undefined): GroupSeat => (muted === undefined ? seat : { ...seat, muted });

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

/** The road of a signed-in person of the room. */
export function memberRoad(chatId: number): SeatRoad {
  const talks = `/api/rooms/${chatId}/group-talks`;

  return {
    socket: (talkId, since, at) => socketAt(`/api/rooms/${chatId}/group-talk?talk=${talkId}&since=${since}&at=${at}`),
    change: async (talkId, seat, change) => (await $fetch<{ groupTalk: GroupTalk }>(appUrl(`${talks}/${talkId}/seats/${seat}`), { method: "PUT", body: change })).groupTalk,
    // Kept alive past a page being left.
    leave: (talkId, seat) => $fetch(appUrl(`${talks}/${talkId}/seats/${seat}`), { method: "DELETE", keepalive: true }),
    invite: (talkId) => $fetch<Invitation>(appUrl(`${talks}/${talkId}/invites`), { method: "POST" }),
    link: (talkId) => $fetch<{ linkId: number; token: string }>(appUrl(`${talks}/${talkId}/links`), { method: "POST" }),
    unlink: (talkId, linkId) => $fetch(appUrl(`${talks}/${talkId}/links/${linkId}`), { method: "DELETE" })
  };
}

/** The road of a guest of a talk link, whose seat the link's cookie holds. */
export function guestRoad(token: string): SeatRoad {
  const link = `/api/talk-links/${token}`;

  return {
    socket: (_talkId, since, at) => socketAt(`${link}/sound?since=${since}&at=${at}`),
    change: async (_talkId, _seat, change) => (await $fetch<{ groupTalk: GroupTalk }>(appUrl(`${link}/seat`), { method: "PUT", body: change })).groupTalk,
    leave: () => $fetch(appUrl(`${link}/seat`), { method: "DELETE", keepalive: true })
  };
}

// The seat one screen holds in a talk, given up as the screen goes; `chatId` is null on a talk link's page.
export function useGroupTalk(chatId: number | null, road: SeatRoad, t: Translate) {
  const state = shallowRef<GroupTalkState>(OFF);
  const island = useIsland(t);
  const notice = `group-talk:${chatId ?? "link"}`;

  const session = new GroupTalkSession({
    async open(handlers) {
      const report = chatId === null ? () => {} : talkRoad(chatId).report;
      const opened = await openTalkDevice(handlers, appUrl("/live-talk/"), report, undefined, undefined, { echoCancelled: true });

      // The lines' player of a talk with one is not used here: every seat's sound goes through the mixer.
      opened.speaker.close();

      return { ears: opened.ears, mixer: groupMixer(opened.output) };
    },
    road,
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
    changed: (next) => (state.value = next),
    failed: (what, error) => {
      console.warn("talk of several:", error);

      island.say({ key: notice, tone: "error", title: failureWords(t, what, error) });
    }
  });

  const hold = import.meta.client && chatId !== null ? useLiveTalks().hold(chatId, () => session.leave()) : null;

  watch(() => state.value.stage !== "off", (on) => (on ? hold?.on() : hold?.off()));
  onScopeDispose(() => {
    session.leave();
    // The watcher may be gone by now.
    hold?.off();
    island.settle(notice);
  });

  return { state, session };
}

// Why a talk did not open, was lost or left something said unkept.
function failureWords(t: Translate, what: "open" | "lost" | "turn", error: unknown): string {
  if (what === "turn") return t("room.error.live_turn_failed");
  if (what === "lost") return t(error === "replaced" ? "room.error.talk_replaced" : error === "unavailable" ? "room.error.live_unavailable" : "room.error.talk_lost");
  // The console's server answers with a status and its own sentence; anything else is the microphone's or the sound's.
  if ((error as { statusCode?: number } | null)?.statusCode !== undefined) return failureText(error, t("room.error.live_unavailable"));

  return t(MICROPHONE_WORDS[faultOf(error)]);
}

const MICROPHONE_WORDS = {
  denied: "room.error.voice_denied",
  absent: "room.error.live_mic_absent",
  busy: "room.error.live_mic_busy",
  shut: "room.error.live_sound_shut",
  silent: "room.error.live_mic_silent",
  failed: "room.error.live_mic_failed"
} as const;
