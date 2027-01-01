import type { ExactMessageId } from "./types";

// What a live talk's routes answer (docs/web.md, 「Live talk」): one JSON object to a line, the answer's words and
// their sound in the order they come.

/** What a turn says of its microphone beside the device's name, read off the settings the browser applied. */
export const MICROPHONE_SETTINGS = ["echoCancellation", "noiseSuppression", "autoGainControl", "sampleRate", "channelCount"] as const;

/** How a talk's microphone was opened and whether sound came in from it, as the console's server logs it. */
export interface LiveMicrophone {
  stage: "opened" | "closed" | "failed";
  speaker: boolean;
  // Since the microphone was asked for.
  seconds: number;
  error: string | null;
  label?: string;
  echoCancellation?: boolean | string;
  noiseSuppression?: boolean;
  autoGainControl?: boolean;
  sampleRate?: number;
  channelCount?: number;
  frames: number;
  // The loudest sample, 0 to 1, and the highest probability of speech.
  peak: number;
  speech: number;
  voices: number;
  silence: string | null;
  // How many times a spoken line's sound ran out before more of it came.
  dry: number;
  // The states of the microphone's sound context and of the answer's.
  context: string | null;
  sounding: string | null;
  // The output's delay as the browser tells it and as the talk uses it, and whether a Bluetooth headset stands.
  outputMs: number | null;
  heardMs: number | null;
  wireless: boolean | null;
}

export const LIVE_MICROPHONE_FIELDS: readonly (keyof LiveMicrophone)[] = [
  ...["stage", "speaker", "seconds", "error", "label"] as const,
  ...MICROPHONE_SETTINGS,
  ...["frames", "peak", "speech", "voices", "silence", "dry", "context", "sounding", "outputMs", "heardMs", "wireless"] as const
];

/** What a turn took on its way to the first sound, in milliseconds. */
export interface LiveTiming {
  // The speech server's hearing, as the receiver measured it.
  hearMs: number | null;
  // From the request to the words heard, then from there to the answer's first words and first whole sentence.
  heardMs: number | null;
  wordsMs: number | null;
  sentenceMs: number | null;
  // From that sentence to its first sound, and from the request to it.
  voiceMs: number;
  serverMs: number;
  // The voice engine's own stages, from its `Speech-Timing` header.
  speech: unknown;
}

export type LiveTalkLine =
  // What was said, and the number its message stands under; null where nothing was heard. `speaker` is the shown name
  // of the account whose voice it sounded like and `unknown` the number of a voice nobody registered, each null where
  // the receiver showed none.
  | { type: "heard"; messageId: ExactMessageId | null; text: string; speaker: string | null; unknown: number | null }
  | { type: "words"; text: string }
  // The turn went on to the supervisor's own round.
  | { type: "handed"; request: string }
  // A sentence about to sound; the sound lines of its number follow it.
  | { type: "sentence"; index: number; text: string }
  // 24 kHz mono 16-bit little-endian samples, base64.
  | { type: "sound"; index: number; data: string }
  | ({ type: "timing" } & LiveTiming)
  // The last line of an answer: `handed` where the supervisor's own answer is still to come.
  | { type: "ended"; answerId: ExactMessageId | null; handed: boolean }
  // `reason` is why it was not heard or said: the voice engine's code, or `unreachable` where no engine answered.
  | { type: "failed"; code: string; handed: boolean; answerId: ExactMessageId | null; reason?: string };

/** What the browser says of its sound over UDP: its offer of a connection, or that the one it had is gone. */
/** Which way a talk's sound now travels. */
export type SoundRoad = "udp" | "websocket";

export type UdpWord = { udp: "offer"; sdp: string } | { udp: "off" } | ({ udp: "failed" } & UdpFailure);

// Where a connection over UDP stopped.
export const UDP_STAGES = ["offer-failed", "no-answer", "none", "answer-refused", "no-connection", "broke"] as const;
export const ADDRESS_KINDS = ["lan", "clat", "cgnat", "public", "name", "v6"] as const;
export const ICE_STATES = ["new", "checking", "connected", "completed", "disconnected", "failed", "closed"] as const;
export const PEER_STATES = ["new", "connecting", "connected", "disconnected", "failed", "closed"] as const;
export const PERMISSION_STATES = ["granted", "denied", "prompt"] as const;

export type UdpStage = (typeof UDP_STAGES)[number];
export type AddressKind = (typeof ADDRESS_KINDS)[number];

/** One road the browser tried: the kinds of its two addresses, the checks it sent and had answered, and those the other
 * side sent. */
export interface UdpPair {
  local: AddressKind | null;
  remote: AddressKind | null;
  sent: number;
  answered: number;
  asked: number;
}

/** Why a connection over UDP did not carry the talk: codes, numbers and kinds of address alone. */
export interface UdpFailure {
  stage: UdpStage;
  // The name of the error the browser gave.
  error: string | null;
  // From the start of the connection to its offer being said, and to the answer coming.
  offerMs: number | null;
  answerMs: number | null;
  ice: string;
  connection: string;
  stunErrors: number[];
  // Whether the page may reach the local network, null where the browser cannot be asked.
  localNetwork: string | null;
  // Null where the browser's statistics were not read.
  pairs: UdpPair[] | null;
}

/** What the browser is told of its sound over UDP: that the road stands and whom to ask for its own address, the answer
 * to its offer, or that no connection stands. */
export type UdpSaid = { udp: "ready"; stun: string[] } | { udp: "answer"; sdp: string } | { udp: "none" }
  // A line of the connection coming to carry a seat of a talk of several.
  | { udp: "seat"; line: number; seat: number };

/** How a line asked over UDP goes, `n` the request's number: the RTP times of its first sample and of the one past its
 * last, or that it cannot be heard out that way. */
export interface UdpLine {
  n: number;
  began?: number;
  ended?: number;
  lost?: boolean;
}

/** What the browser says on a talk's socket beside its sound, one JSON object to a text frame; its sound goes as
 * binary frames of 16 kHz mono 16-bit little-endian samples (docs/web.md, 「The live talk's socket」). */
export type LiveSocketWord =
  | ({ type: "udp" } & UdpWord)
  // The road the browser now hears by, told as it changes.
  | { type: "road"; road: SoundRoad }
  // A line of a talk of one sent over its UDP connection from its `from`th second, and the one now sent stopped.
  | { type: "line"; briefingId: number; from: number; n: number }
  | { type: "line-stop" }
  // Speech began over the agent's voice, and how far into which of its messages.
  | { type: "over" }
  | { type: "cut"; messageId: ExactMessageId; seconds: number }
  // What the last `over` and `cut` were said of was no speech.
  | { type: "uncut" }
  // The talk is ended and the socket kept for its last words alone.
  | { type: "leaving" }
  // A talk of several: whether the sound sent from here on carries this person's voice.
  | { type: "voiced"; on: boolean }
  // A line began to sound `agoMs` ago, its first sound having been held `playMs` before it played.
  | { type: "sounded"; messageId: ExactMessageId; agoMs: number; playMs: number }
  // Where the line sounding here was at the ear at `at`, which the console's server hands the voice engine.
  | ({ type: "heard"; briefingId: number; phase: LiveVoicePhase } & LivePlace)
  // A line's sound could not be played, ran out while it played, or was made up for packets that did not come.
  | { type: "voice-fault"; messageId: ExactMessageId; code: VoiceFault; gap?: LiveGap }
  | ({ type: "beat" } & LiveBeat);

/** What the browser says of itself each second, answered by its `n`: since the beat before, the longest its own timer
 * stood still and the longest its microphone made no sound, whether the page was hidden or offline, and the code the
 * socket before this one closed with. */
export interface LiveBeat {
  n: number;
  sleptMs: number;
  unmadeMs: number;
  hidden: boolean;
  offline: boolean;
  broke: number | null;
}

/** What beats say, without their number. */
export type LiveBeaten = Omit<LiveBeat, "n">;

export const NOTHING_BEATEN: Readonly<LiveBeaten> = { sleptMs: 0, unmadeMs: 0, hidden: false, offline: false, broke: null };

/** Two beats' words as one. */
export function joinedBeats(one: LiveBeaten, next: LiveBeaten): LiveBeaten {
  return {
    sleptMs: Math.max(one.sleptMs, next.sleptMs),
    unmadeMs: Math.max(one.unmadeMs, next.unmadeMs),
    hidden: one.hidden || next.hidden,
    offline: one.offline || next.offline,
    broke: next.broke ?? one.broke
  };
}

export const VOICE_FAULTS = ["broken", "dry", "concealed"] as const;

export type VoiceFault = (typeof VOICE_FAULTS)[number];

/** Where a line's sound ran out, `atMs` into it, and for how long; `bytes` of it had come then, and the next piece
 * was waited for `waitMs`. Whole numbers. */
export interface LiveGap {
  atMs: number;
  gapMs: number;
  bytes?: number;
  waitMs?: number;
}

/** A voice of the talk as far as it is told apart. `number` stays while the talk does, `speaker` is the name it is
 * known by and `unknown` the number of a voice nobody registered; `settled` once nothing more is to be told of it. */
export interface LiveVoice {
  number: number;
  speaker: string | null;
  unknown: number | null;
  settled: boolean;
}

/** A part as it was kept: null `messageId` where it left nothing, `voice` null where nobody was told apart. */
export interface LiveHeard {
  messageId: ExactMessageId | null;
  voice: LiveVoice | null;
  // Every line of the agent's in the room held unsounded as the part was kept.
  held: ExactMessageId[];
}

/** The stages of an answer's way from the end of what was said to its first sound, in the order they pass. */
export const LIVE_STAGES = ["quietMs", "hearingMs", "keptMs", "enteredMs", "recallMs", "toolsMs", "thinkingMs", "speakMs", "voiceMs", "playMs", "restMs"] as const;

export type LiveStage = (typeof LIVE_STAGES)[number];

/** One answer's time by stage in milliseconds, as the receiver measured it; a stage it does not know is left out. */
export type LiveStages = Partial<Record<LiveStage, number>> & { totalMs: number };

/** What the console's server says on a talk's socket, one JSON object to a text frame. */
export type LiveSocketEvent =
  // `betweenLinesMs` is the pause the browser leaves between two lines of the agent's that would touch.
  // `stun` stands where a talk of one can have its lines over UDP.
  | { type: "ready"; betweenLinesMs: number; stun?: string[] }
  | ({ type: "udp" } & UdpSaid)
  | ({ type: "line" } & UdpLine)
  // A talk of several: the voice mark of a seat heard over UDP, as it changes.
  | { type: "seat-voiced"; seat: number; on: boolean }
  // Whether a part is being said; false only after every part it opened was told.
  | { type: "speaking"; on: boolean }
  // Whether a device's voice is being heard, which no part is made of.
  | { type: "background"; on: boolean }
  // The words so far of the part being said.
  | { type: "partial"; text: string; voice: LiveVoice | null }
  // A part the speaker finished; `to` is the sample, of all this socket was sent, the next part begins with.
  | ({ type: "part"; text: string; to: number } & LiveHeard)
  // The stages of the answer a line told as sounded gave.
  | { type: "stages"; messageId: ExactMessageId; stages: LiveStages }
  // No part still to be told holds any sound before the sample `to`.
  | { type: "quiet"; to: number }
  | { type: "beat"; n: number }
  // A talk of several: this socket's seat, and the talk as its reader sees it, told again as it changes.
  | { type: "seat"; seat: number; groupTalk: GroupTalk }
  | { type: "group-talk"; groupTalk: GroupTalk }
  // Who sits in it, who is muted and who cannot answer.
  | { type: "standing"; seats: { seat: number; muted: boolean; deafened?: boolean; unable?: boolean }[] }
  // A seat's words so far, this socket's own seat's among them; empty clears them.
  | { type: "seat-words"; seat: number; text: string }
  // A supervisor's line starting, going on or stopping to sound on its seat: `atMs` of `ofMs` of its sound gone out,
  // and as it stops whether it was said to its end. A server that tells no place sends neither.
  | { type: "line-sound"; seat: number; messageId: ExactMessageId | null; on: boolean; atMs?: number; ofMs?: number | null; whole?: boolean }
  // The talk is over for this seat.
  | { type: "ended" }
  // `to` as a part's, where a part was not kept.
  | { type: "failed"; code: string; reason?: string; to?: number };

/** How a line of a live talk stands on the device that sounds it. */
export const LIVE_VOICE_PHASES = ["playing", "paused", "ended"] as const;

export type LiveVoicePhase = (typeof LIVE_VOICE_PHASES)[number];

/** Where a line was heard on the device sounding it: `second` of the line, which may be before its start, at `at` (ms)
 * of the console server's clock. */
export interface LivePlace {
  second: number;
  at: number;
}

/** The bit of a talk of several's frame number that says the frame carries a voice; the number is the other 31. */
export const VOICED_FRAME = 0x8000_0000;

/** The close of a seat's socket whose seat another socket took over; no new one is opened for it. */
export const SEAT_REPLACED = 4001;

/** A seat of a talk of several: a person's, a guest's or a supervisor's. `supervisor` stands in a guest's view alone,
 * where `agentName` does not; the rest in a member's alone. */
export interface GroupSeat {
  seat: number;
  name: string;
  muted: boolean;
  // The person hears nobody; absent where the receiver tells none.
  deafened?: boolean;
  // A supervisor whose talk cannot answer now; absent from a receiver that does not say.
  unable?: boolean;
  mine: boolean;
  agentName?: string | null;
  // A person's own account, and the name of the person a supervisor belongs to; in a member's view alone.
  account?: number | null;
  owner?: string | null;
  // One come by a talk link; in a member's view alone.
  guest?: boolean;
  supervisor?: boolean;
  out?: boolean;
  server?: string;
}

export interface GroupTalk {
  talkId: number;
  seats: GroupSeat[];
  // The supervisors of the room that did not sit, with why.
  absent?: { agent: string; reason: "live-off" | "voiceless" }[];
}
