import { ref } from "vue";

import { UNCACHED_FIELD } from "#shared/config";
import { bytesOf } from "./live-talk";
import { heardTime } from "./live-spectrum";
import { soundOutput, talkPlayer, talkRoad } from "./live-talk-device";
import { mediaUrl, playAlone } from "./player";

import type { TalkPlayer, TalkRoad } from "./live-talk";
import type { FeedItem } from "./room";
import type { ExactMessageId } from "#shared/types";

// One line's voice played from its chip (docs/web.md, the room screen's sound messages): a line that kept its
// recording plays it, any other is said again by the voice.

/** What a chip's line sounds through. */
export interface ChipDevice {
  // Plays a recording to its end, or until the signal aborts; rejects where it cannot be played. `playing` is told
  // each time the sound starts or is held, by the screen or by anything else.
  recording: (url: string, signal: AbortSignal, playing: (on: boolean) => void) => Promise<void>;
  // The recording's place and length, in seconds; the length null until it is known.
  recorded: () => { position: number; length: number | null };
  // The said-again line's player, and the time on its clock that is heard now.
  player: TalkPlayer;
  heard: () => number;
  pause: () => void;
  resume: () => Promise<void>;
  close: () => void;
}

export type ChipState = "starting" | "playing" | "paused";

/** A sentence of a said-again line, in seconds from the line's first sound; `whole` once all its sound has come. */
export interface ChipSentence {
  text: string;
  start: number;
  seconds: number;
  whole: boolean;
}

/** Where the line that sounds stands, in seconds. `sentences` is null for a recording. */
export interface ChipPlace {
  key: string;
  playing: boolean;
  position: number;
  length: number | null;
  sentences: readonly ChipSentence[] | null;
}

interface SaidAgain {
  // The first sound's time on the player's clock, and where the line was held.
  from: number | null;
  held: number | null;
  sentences: ChipSentence[];
  length: number | null;
}

interface Sounding {
  device: ChipDevice;
  step: AbortController;
  sounded: boolean;
  said: SaidAgain | null;
}

/** What of a row a chip plays. */
export type ChipRow = Pick<FeedItem, "key" | "messageId" | "sounds"> & { voiceNote?: Pick<NonNullable<FeedItem["voiceNote"]>, "id"> };

/** The chip a row stands: turning while its recording is made, ready to be pressed, or none. */
export function chipStanding(row: FeedItem, speaks: boolean): "making" | "ready" | null {
  if (row.voiceUnkept?.making === true) return "making";

  return row.voiceNote !== undefined || (speaks && row.sayable === true) ? "ready" : null;
}

export interface ChipDeps {
  // Called in the press that starts a line, which is when a phone allows sound.
  open: () => ChipDevice;
  speech: TalkRoad["speech"];
  recordingUrl: (messageId: ExactMessageId, attachmentId: number) => string;
  changed: (current: string | null, state: ChipState | null) => void;
  // `reason` is why the voice did not say the line, where it was told.
  failed: (reason?: string) => void;
}

/** Whether a voice chip of the page is being heard. */
export const voiceChipSounding = ref(false);

export class VoiceChipPlayer {
  // The key of the line that sounds or is about to; null where none does.
  current: string | null = null;
  state: ChipState | null = null;
  private sounding: Sounding | null = null;

  constructor(private readonly deps: ChipDeps) {}

  // The line pressed again is held where it is or carries on, and another takes over. A line said again with no sound
  // yet is let go, and what was asked for it with it.
  toggle(row: ChipRow): void {
    if (this.sounding !== null && row.key === this.current) {
      // A heard sound's line has no held state: its next press ends it.
      if (row.sounds !== undefined || (this.sounding.said !== null && this.sounding.said.from === null)) this.stop();
      else if (this.state === "paused") this.resume(this.sounding);
      else this.pause(this.sounding);

      return;
    }

    this.stop();

    if (row.messageId === null) return;

    const sounding: Sounding = {
      device: this.deps.open(),
      step: new AbortController(),
      sounded: false,
      said: row.voiceNote === undefined ? { from: null, held: null, sentences: [], length: null } : null
    };

    this.sounding = sounding;
    this.set(row.key, "starting");
    void this.run(row, row.messageId, sounding);
  }

  place(): ChipPlace | null {
    if (this.sounding === null || this.current === null) return null;

    const { device, said } = this.sounding;
    const at = { key: this.current, playing: this.state === "playing" };

    if (said === null) return { ...at, ...device.recorded(), sentences: null };

    const position = said.from === null ? 0 : Math.max(0, (said.held ?? device.heard()) - said.from);

    return { ...at, position, length: said.length, sentences: said.sentences };
  }

  stop(): void {
    if (this.sounding === null) return;

    const { device, step } = this.sounding;

    this.sounding = null;
    step.abort();
    device.close();
    this.set(null, null);
  }

  private pause({ device, said }: Sounding): void {
    if (said !== null) said.held = device.heard();

    device.pause();
    this.set(this.current, "paused");
  }

  private resume({ device, said, sounded, step }: Sounding): void {
    if (said !== null) said.held = null;

    this.set(this.current, sounded ? "playing" : "starting");
    void device.resume().catch((error: unknown) => {
      if (step.signal.aborted || (error as Error).name === "AbortError") return;

      console.warn("voice chip:", error);
      this.stop();
      this.deps.failed();
    });
  }

  private set(current: string | null, state: ChipState | null): void {
    this.current = current;
    this.state = state;
    this.deps.changed(current, state);
  }

  private async run(row: ChipRow, messageId: ExactMessageId, sounding: Sounding): Promise<void> {
    const { device, step: { signal } } = sounding;
    const playing = (on: boolean): void => {
      if (signal.aborted) return;
      if (on) sounding.sounded = true;

      const state = on ? "playing" : "paused";

      if (this.state !== state) this.set(row.key, state);
    };
    let failed: { reason?: string } | null = null;

    try {
      if (row.voiceNote !== undefined) {
        const url = this.deps.recordingUrl(messageId, row.voiceNote.id);
        // A sound's recording goes when its message is deleted, so the browser keeps no copy of it.
        const asked = row.sounds === undefined ? url : `${url}&${UNCACHED_FIELD}=1`;

        await device.recording(asked, signal, playing);
      } else {
        failed = await this.say(messageId, sounding);
      }
    } catch (error) {
      failed = {};

      if (!signal.aborted) console.warn("voice chip:", error);
    }

    if (signal.aborted) return;

    this.stop();

    if (failed !== null) this.deps.failed(failed.reason);
  }

  // Null once the line was said, or why it was not.
  private async say(messageId: ExactMessageId, sounding: Sounding): Promise<{ reason?: string } | null> {
    const { device, step: { signal } } = sounding;
    const said = sounding.said!;
    const lines = await this.deps.speech(messageId, signal);
    const texts = new Map<number, string>();
    let sentence = -1;

    if (lines === null) return {};

    const whole = (): void => {
      for (const one of said.sentences) one.whole = true;
    };

    for await (const line of lines) {
      if (signal.aborted) return null;

      if (line.type === "sentence") {
        texts.set(line.index, line.text);
        whole();
      } else if (line.type === "sound") {
        const piece = device.player.play(bytesOf(line.data));

        said.from ??= piece.at;

        if (line.index !== sentence) {
          sentence = line.index;
          said.sentences.push({ text: texts.get(sentence) ?? "", start: piece.at - said.from, seconds: 0, whole: false });
        }

        const last = said.sentences.at(-1)!;

        last.seconds = piece.at + piece.seconds - said.from - last.start;
        sounding.sounded = true;

        // A line held while it still arrives stays held.
        if (this.state === "starting") this.set(this.current, "playing");
      } else if (line.type === "failed") {
        return { reason: line.reason };
      }
    }

    whole();

    const last = said.sentences.at(-1);

    said.length = last === undefined ? null : last.start + last.seconds;

    if (!signal.aborted) await device.player.drained();

    return null;
  }
}

// The browser's sound for one line. Its element stands on the page as one of the page's players, so it and they take
// the sound from each other and a briefing waits behind it.
function chipDevice(): ChipDevice {
  const element = new Audio();
  const context = new AudioContext();

  element.dataset.player = "";
  element.dataset.voiceChip = "";
  element.hidden = true;
  document.body.append(element);
  // Touched in the press, so a phone lets it play once its address is set.
  element.load();
  void context.resume();

  const player = talkPlayer(soundOutput(context));
  let recording = false;
  const alone = (): void => playAlone(element, document.querySelectorAll<HTMLMediaElement>("[data-player]"));

  alone();

  return {
    player,
    heard: () => heardTime(context),
    recorded: () => ({ position: element.currentTime, length: Number.isFinite(element.duration) ? element.duration : null }),
    pause() {
      element.pause();
      void context.suspend();
    },
    async resume() {
      alone();
      await (recording ? element.play() : context.resume());
    },
    recording: (url, signal, playing) =>
      new Promise((done, fail) => {
        const settle = (): void => {
          element.onplaying = element.onpause = element.onended = element.onerror = null;
          signal.removeEventListener("abort", abort);
        };
        const abort = (): void => {
          element.pause();
          settle();
          done();
        };
        const broken = (error: unknown): void => {
          settle();
          fail(error);
        };

        // The element's own state is read, as an event can arrive after the press that overtook it.
        element.onplaying = () => {
          if (!element.paused) playing(true);
        };
        element.onpause = () => {
          if (element.paused && !element.ended) playing(false);
        };
        element.onended = () => {
          settle();
          done();
        };
        element.onerror = () => broken(new Error("the recording cannot be played"));
        signal.addEventListener("abort", abort);
        element.src = url;
        recording = true;
        void element.play().catch((error: unknown) => {
          // A pause that overtook the start is no fault of the recording's.
          if (!signal.aborted && (error as Error).name !== "AbortError") broken(error);
        });
      }),
    close() {
      element.pause();
      element.remove();
      player.close();
      void context.close();
    }
  };
}

// The chip player of one room, stopped as the screen goes.
export function useVoiceChipPlayer(chatId: number, failed: (reason?: string) => void) {
  const current = ref<string | null>(null);
  const state = ref<ChipState | null>(null);
  const chip = new VoiceChipPlayer({
    open: chipDevice,
    speech: talkRoad(chatId).speech,
    recordingUrl: (messageId, attachmentId) => `${mediaUrl("audio", chatId, messageId)}?item=${attachmentId}`,
    changed: (row, on) => {
      current.value = row;
      state.value = on;
      voiceChipSounding.value = on === "playing";
    },
    failed
  });

  // Another player of the page starting takes the sound.
  const yielded = (event: Event): void => {
    const other = event.target;

    // A briefing's element is muted while it sounds through a sound context.
    if (other instanceof HTMLMediaElement && other.matches("[data-player]:not([data-voice-chip])") && (!other.muted || other.matches("[data-briefing]"))) chip.stop();
  };

  onMounted(() => document.addEventListener("play", yielded, true));
  onScopeDispose(() => {
    document.removeEventListener("play", yielded, true);
    chip.stop();
  });

  return { current, state, toggle: (row: ChipRow) => chip.toggle(row), place: () => chip.place(), stop: () => chip.stop() };
}
