import { microphoneAsked } from "./live-talk-device";
import { nonEmptyText } from "#shared/answer-values";

import type { RealTimeVADOptions } from "@ricky0123/vad-web";
import type { Ref } from "vue";
import type { Translate } from "#shared/wording";

// This browser's microphone, speaker and input sensitivity (docs/web.md, 「Live talk」): kept in this browser alone,
// since a device's id means nothing in another one.

export interface AudioChoice {
  // A device's id; null takes the browser's default.
  input: string | null;
  output: string | null;
  // 0 to 100; the higher, the quieter a voice that begins a turn may be.
  sensitivity: number;
  // Whether the talk sounds as loud as a speakerphone: the microphone opens without echo cancellation.
  speaker: boolean;
}

const AUDIO_KEY = "bmo-web.audio-devices";
const AUDIO_STATE = "bmo-audio-devices";
const MIDDLE_SENSITIVITY = 50;
const UNCHOSEN: AudioChoice = { input: null, output: null, sensitivity: MIDDLE_SENSITIVITY, speaker: false };

const sensitivityOf = (value: unknown): number =>
  typeof value === "number" && value >= 0 && value <= 100 ? value : MIDDLE_SENSITIVITY;

/** The choice a kept value holds; whatever it does not hold rightly is the default. */
export function audioChoiceOf(raw: string | null): AudioChoice {
  let kept: unknown = null;

  try {
    kept = JSON.parse(raw ?? "null");
  } catch {
    // A broken value holds nothing.
  }

  if (typeof kept !== "object" || kept === null) return { ...UNCHOSEN };

  const { input, output, sensitivity, speaker } = kept as Record<string, unknown>;

  return { input: nonEmptyText(input), output: nonEmptyText(output), sensitivity: sensitivityOf(sensitivity), speaker: speaker === true };
}

export function keptAudioChoice(): AudioChoice {
  try {
    return audioChoiceOf(window.localStorage.getItem(AUDIO_KEY));
  } catch {
    // A browser that keeps nothing talks on its defaults.
    return { ...UNCHOSEN };
  }
}

/** The choice as the settings hold it, and what changes it and keeps it in this browser. */
export function useAudioChoice(): { choice: Ref<AudioChoice>; keep: (next: Partial<AudioChoice>) => void } {
  const choice = useState<AudioChoice>(AUDIO_STATE, () => ({ ...UNCHOSEN }));

  // Read once mounted: a page drawn on the server knows nothing of this browser.
  onMounted(() => (choice.value = keptAudioChoice()));

  function keep(next: Partial<AudioChoice>): void {
    choice.value = { ...choice.value, ...next };

    try {
      window.localStorage.setItem(AUDIO_KEY, JSON.stringify(choice.value));
    } catch {
      // A browser that refuses storage still shows the choice for this visit.
    }
  }

  return { choice, keep };
}

/** What a screen picks this browser's microphone and speaker from: the devices there are, listed again as they come
 * and go, and the choice, kept as it is set. */
export function useAudioDevices(t: Translate) {
  const { choice, keep } = useAudioChoice();
  const devices = shallowRef<Awaited<ReturnType<typeof audioDevices>>>({ inputs: [], outputs: [] });
  const choosable = ref(true);

  // The default first, then each device; a chosen one the browser does not list, gone or not yet named, keeps a place.
  function choices(listed: MediaDeviceInfo[], chosen: string | null, unnamed: string): { label: string; value: string }[] {
    const named = listed.map((one, at) => ({ label: one.label || t(unnamed, { number: at + 1 }), value: one.deviceId }));

    if (chosen !== null && !named.some((one) => one.value === chosen)) named.push({ label: t("audio.label.saved_device"), value: chosen });

    return [{ label: t("audio.label.default_device"), value: "" }, ...named];
  }

  const inputs = computed(() => choices(devices.value.inputs, choice.value.input, "audio.label.microphone"));
  const outputs = computed(() => choices(devices.value.outputs, choice.value.output, "audio.label.speaker"));
  const input = computed({ get: () => choice.value.input ?? "", set: (chosen: string) => keep({ input: chosen || null }) });
  const output = computed({ get: () => choice.value.output ?? "", set: (chosen: string) => keep({ output: chosen || null }) });

  async function list(): Promise<void> {
    devices.value = await audioDevices();
  }

  onMounted(() => {
    choosable.value = outputChoosable();
    navigator.mediaDevices.addEventListener("devicechange", list);
    void list();
  });

  onBeforeUnmount(() => navigator.mediaDevices.removeEventListener("devicechange", list));

  return { choice, keep, choosable, inputs, outputs, input, output, list };
}

/** The voice detector's thresholds: to begin a voice, to begin one over the agent's own sound, and to end one. */
export function thresholdsOf(sensitivity: number, speaker = false): { begin: number; speaking: number; end: number } {
  const below = MIDDLE_SENSITIVITY - sensitivity;

  // Without echo cancellation the agent's own voice is heard, so no voice may break in while it sounds.
  return { begin: 0.5 + below * 0.006, speaking: speaker ? 2 : 0.85 + below * 0.002, end: 0.35 + below * 0.004 };
}

/** Whether the speaker mode is offered: a touch device is the one held to an ear. */
export function speakerChoosable(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

/** Whether a talk says how to raise a phone's sound: a page cannot read a volume, and Apple's phones are not told. */
export function volumeHintWanted(): boolean {
  return speakerChoosable() && !navigator.vendor.startsWith("Apple");
}

/** Whether this browser can send a sound context to a chosen speaker. */
export function outputChoosable(): boolean {
  return typeof AudioContext !== "undefined" && "setSinkId" in AudioContext.prototype;
}

/** Sends a context's sound to the chosen speaker; one that is gone leaves it on the default. */
export async function playOn(context: AudioContext, output: string | null): Promise<void> {
  if (output === null || !("setSinkId" in context) || typeof context.setSinkId !== "function") return;

  try {
    await context.setSinkId(output);
  } catch {
    // The context stays on the browser's default speaker.
  }
}

/** The microphones and speakers there are; a browser names them only once the microphone was allowed. */
export async function audioDevices(): Promise<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }> {
  // Chrome's "default" entry is the unchosen device over again.
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((one) => one.deviceId !== "" && one.deviceId !== "default");

  return {
    inputs: devices.filter((one) => one.kind === "audioinput"),
    outputs: devices.filter((one) => one.kind === "audiooutput")
  };
}

/** Opens a microphone with a voice detector listening to it; closing lets go of both. */
export async function openDetector(input: string | null, assets: string, options: Partial<RealTimeVADOptions>) {
  // Asked for before anything is awaited: a phone allows the microphone from a press alone.
  const asked = navigator.mediaDevices.getUserMedia(microphoneAsked(input));
  const context = new AudioContext();
  let stream: MediaStream | null = null;
  const release = (): void => {
    for (const track of stream?.getTracks() ?? []) track.stop();

    void context.close();
  };

  try {
    stream = await asked;

    const { MicVAD, utils } = await import("@ricky0123/vad-web");
    const given = stream;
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
      ...options
    });

    return {
      utils,
      close: async (): Promise<void> => {
        await vad.destroy();
        release();
      }
    };
  } catch (error) {
    release();

    throw error;
  }
}

/** Listens to a microphone, telling how likely each frame is speech; answers what stops it. */
export async function testMicrophone(input: string | null, assets: string, level: (speech: number) => void): Promise<() => void> {
  const detector = await openDetector(input, assets, { onFrameProcessed: (probabilities) => level(probabilities.isSpeech) });

  return () => void detector.close();
}
