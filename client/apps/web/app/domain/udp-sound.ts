import type { AddressKind, UdpFailure, UdpPair, UdpSaid, UdpStage, UdpWord } from "#shared/live-talk";

// A talk's WebRTC connection to the receiver (docs/web.md, 「Sound over UDP」): made beside the websocket, which carries
// the sound whenever this one does not stand, and tried again after it fails.

// How long a connection has to stand, from the moment it is begun.
export const UDP_CONNECT_MS = 5_000;
export const UDP_RETRY_MS = 30_000;
// How long each thing said of a failed connection is waited for before it is closed.
export const UDP_STATS_MS = 1_000;
// How long the addresses of the device are gathered before the offer goes with those found.
const GATHER_MS = 500;
const BROKEN: ReadonlySet<string> = new Set(["disconnected", "failed", "closed"]);

export interface UdpReceiver {
  track: MediaStreamTrack;
  jitterBufferTarget?: number | null;
  getSynchronizationSources: () => readonly { rtpTimestamp: number }[];
}

/** One entry of a connection's statistics, as far as it is read. */
export interface UdpStat {
  id: string;
  type: string;
  address?: string | null;
  localCandidateId?: string;
  remoteCandidateId?: string;
  requestsSent?: number;
  responsesReceived?: number;
  requestsReceived?: number;
  concealedSamples?: number;
  silentConcealedSamples?: number;
}

/** What is asked of an `RTCPeerConnection`. */
export interface UdpPeer {
  addTransceiver: (sent: MediaStreamTrack | "audio", init: { direction: "sendrecv" | "recvonly" }) => { receiver: UdpReceiver };
  createOffer: () => Promise<RTCSessionDescriptionInit>;
  setLocalDescription: (description: RTCSessionDescriptionInit) => Promise<void>;
  setRemoteDescription: (description: RTCSessionDescriptionInit) => Promise<void>;
  readonly localDescription: { sdp: string } | null;
  readonly iceGatheringState: string;
  readonly connectionState: string;
  readonly iceConnectionState: string;
  getStats: () => Promise<{ forEach: (run: (stat: UdpStat) => void) => void }>;
  addEventListener: (type: "connectionstatechange" | "icegatheringstatechange" | "icecandidateerror", run: (event: Event) => void) => void;
  close: () => void;
}

/** What a connection asks of the browser. */
export interface UdpBrowser {
  peer: (config: RTCConfiguration) => UdpPeer;
  after: (ms: number, run: () => void) => () => void;
  // Runs `run` each time the device's network changes; answers how to call that off.
  changes: (run: () => void) => () => void;
  // The state of the page's permission to reach the local network; rejects where the browser knows no such thing.
  localNetwork: () => Promise<string>;
}

/** A line's sound as it is played. */
export interface PlayedTrack {
  stop: () => void;
  level: (gain: number) => void;
}

export interface UdpSoundDeps extends UdpBrowser {
  // What the first line sends, this connection's to silence and to stop.
  track: MediaStreamTrack;
  // How many audio lines are offered, each of which sound may come on.
  lines: number;
  // How much sound the browser is asked to hold before playing it, against packets that come late.
  jitterMs: number;
  play: (track: MediaStreamTrack) => PlayedTrack;
  say: (word: UdpWord) => void;
  // Told as the connection comes to stand and as it stops standing, not as it is closed.
  stood: (up: boolean) => void;
}

export interface UdpSound {
  // The road stands: a connection is made and kept from here on. Later words of it change nothing.
  start: (stun: readonly string[]) => void;
  told: (said: Exclude<UdpSaid, { udp: "ready" }>) => void;
  readonly up: boolean;
  // The RTP time of the first line's sound last played; undefined where none was lately.
  playing: () => number | undefined;
  // The samples, at 48 kHz, made up so far where packets did not come, silence left out; undefined where unread.
  concealed: () => Promise<number | undefined>;
  mute: (on: boolean) => void;
  // How loud each line is played, by the seat it carries; undefined for a line not said to carry one.
  levels: (of: (seat: number | undefined) => number) => void;
  close: () => void;
}

interface Connection {
  peer: UdpPeer;
  first: UdpReceiver;
  played: PlayedTrack[];
  // The seat each line carries, by the line's number.
  seats: Map<number, number>;
  calledOff: () => void;
  // Where it stands, should it fail now, and what is told of it then.
  stage: UdpStage;
  began: number;
  offerMs: number | null;
  answerMs: number | null;
  stunErrors: Set<number>;
}

// The other side's words with ten milliseconds asked of each frame this side sends.
const briefly = (sdp: string): string => sdp.replace(/a=fmtp:\d+ [^\r\n]*/g, "$&\r\na=ptime:10\r\na=maxptime:10");

/** What kind of address `address` is, null where the browser tells none. */
export function addressKind(address: string | null | undefined): AddressKind | null {
  if (!address) return null;
  if (address.endsWith(".local")) return "name";
  if (address.includes(":")) return "v6";

  const [a = 0, b = 0, c = 0] = address.split(".").map(Number);

  if (a === 192 && b === 0 && c === 0) return "clat";
  if (a === 100 && b >= 64 && b <= 127) return "cgnat";

  const local = a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);

  return local ? "lan" : "public";
}

async function pairsOf(peer: UdpPeer): Promise<UdpPair[]> {
  const stats = new Map<string, UdpStat>();

  (await peer.getStats()).forEach((stat) => stats.set(stat.id, stat));

  const kindOf = (id: string | undefined): AddressKind | null => addressKind(stats.get(id ?? "")?.address);

  return [...stats.values()]
    .filter((stat) => stat.type === "candidate-pair")
    .map((pair) => ({ local: kindOf(pair.localCandidateId), remote: kindOf(pair.remoteCandidateId), sent: pair.requestsSent ?? 0, answered: pair.responsesReceived ?? 0, asked: pair.requestsReceived ?? 0 }));
}

// The samples made up across the lines received, silence left out; undefined where no entry tells.
function madeUpIn(stats: Awaited<ReturnType<UdpPeer["getStats"]>> | null): number | undefined {
  let made: number | undefined;

  stats?.forEach((stat) => {
    if (stat.type === "inbound-rtp" && stat.concealedSamples !== undefined) made = (made ?? 0) + stat.concealedSamples - (stat.silentConcealedSamples ?? 0);
  });

  return made;
}

export function udpSound(deps: UdpSoundDeps): UdpSound {
  let stun: readonly string[] | null = null;
  let held: Connection | null = null;
  let up = false;
  let closed = false;
  let loud: (seat: number | undefined) => number = () => 1;
  let retry = (): void => {};
  let unwatch = (): void => {};

  // The connection held let go, its peer left open.
  const release = (): UdpPeer | null => {
    const connection = held;

    if (connection === null) return null;

    held = null;
    connection.calledOff();

    for (const one of connection.played) one.stop();

    return connection.peer;
  };
  const within = <T>(asked: Promise<T>): Promise<T | null> =>
    new Promise((done) => {
      const calledOff = deps.after(UDP_STATS_MS, () => done(null));
      const settle = (value: T | null): void => {
        calledOff();
        done(value);
      };

      asked.then(settle, () => settle(null));
    });
  // A closed peer tells no statistics, so it is closed only once they are read.
  const report = async (peer: UdpPeer, known: Omit<UdpFailure, "localNetwork" | "pairs">): Promise<void> => {
    const [pairs, localNetwork] = await Promise.all([within(pairsOf(peer)), within(deps.localNetwork())]);

    peer.close();
    if (!closed) deps.say({ udp: "failed", ...known, localNetwork, pairs });
  };
  const level = ({ played, seats }: Connection): void => played.forEach((one, line) => one.level(loud(seats.get(line))));
  const fail = (connection: Connection, error?: unknown): void => {
    if (held !== connection) return;

    const stood = up;
    const { peer, offerMs, answerMs } = connection;
    const known = {
      stage: stood ? "broke" : connection.stage,
      error: error instanceof Error ? error.name : null,
      offerMs,
      answerMs,
      ice: peer.iceConnectionState,
      connection: peer.connectionState,
      stunErrors: [...connection.stunErrors]
    } satisfies Omit<UdpFailure, "localNetwork" | "pairs">;

    up = false;
    release();
    deps.say({ udp: "off" });
    if (stood) deps.stood(false);
    retry = deps.after(UDP_RETRY_MS, attempt);
    void report(peer, known);
  };
  const since = (began: number): number => Math.round(performance.now() - began);
  const gathered = (peer: UdpPeer): Promise<void> =>
    new Promise((done) => {
      if (peer.iceGatheringState === "complete") return done();

      const calledOff = deps.after(GATHER_MS, done);

      peer.addEventListener("icegatheringstatechange", () => {
        if (peer.iceGatheringState !== "complete") return;

        calledOff();
        done();
      });
    });
  const offer = async (connection: Connection): Promise<void> => {
    const { peer } = connection;

    await peer.setLocalDescription(await peer.createOffer());
    await gathered(peer);

    if (held !== connection) return;

    deps.say({ udp: "offer", sdp: peer.localDescription!.sdp });
    connection.offerMs = since(connection.began);
    connection.stage = "no-answer";
  };

  function attempt(): void {
    retry();

    const servers = stun!.map((server) => `stun:${server}`);
    const peer = deps.peer({ iceServers: servers.length === 0 ? [] : [{ urls: servers }], bundlePolicy: "max-bundle" });
    const lines = [peer.addTransceiver(deps.track, { direction: "sendrecv" })];

    while (lines.length < deps.lines) lines.push(peer.addTransceiver("audio", { direction: "recvonly" }));

    const played = lines.map(({ receiver }) => {
      receiver.jitterBufferTarget = deps.jitterMs;

      return deps.play(receiver.track);
    });
    const connection: Connection = { peer, first: lines[0]!.receiver, played, seats: new Map(), calledOff: () => {}, stage: "offer-failed", began: performance.now(), offerMs: null, answerMs: null, stunErrors: new Set() };

    held = connection;
    level(connection);
    connection.calledOff = deps.after(UDP_CONNECT_MS, () => fail(connection));
    peer.addEventListener("icecandidateerror", (event) => connection.stunErrors.add((event as RTCPeerConnectionIceErrorEvent).errorCode));
    peer.addEventListener("connectionstatechange", () => {
      if (held !== connection) return;
      if (BROKEN.has(peer.connectionState)) return fail(connection);
      if (peer.connectionState !== "connected") return;

      connection.calledOff();
      if (up) return;

      up = true;
      deps.stood(true);
    });
    void offer(connection).catch((error: unknown) => fail(connection, error));
  }

  return {
    start(servers) {
      if (closed || stun !== null) return;

      stun = servers;
      unwatch = deps.changes(() => {
        if (held === null) attempt();
      });
      attempt();
    },
    told(said) {
      const connection = held;

      if (connection === null) return;

      if (said.udp === "seat") {
        connection.seats.set(said.line, said.seat);

        return level(connection);
      }

      if (said.udp !== "answer") {
        connection.stage = "none";

        return fail(connection);
      }

      connection.answerMs = since(connection.began);
      connection.stage = "no-connection";
      void connection.peer.setRemoteDescription({ type: "answer", sdp: briefly(said.sdp) }).catch((error: unknown) => {
        connection.stage = "answer-refused";
        fail(connection, error);
      });
    },
    get up() {
      return up;
    },
    playing: () => held?.first.getSynchronizationSources()[0]?.rtpTimestamp,
    async concealed() {
      return madeUpIn(held === null ? null : await within(held.peer.getStats()));
    },
    mute(on) {
      deps.track.enabled = !on;
    },
    levels(of) {
      loud = of;
      if (held !== null) level(held);
    },
    close() {
      closed = true;
      up = false;
      retry();
      unwatch();
      release()?.close();
      deps.track.stop();
    }
  };
}

export const udpBrowser: UdpBrowser = {
  peer: (config) => new RTCPeerConnection(config),
  after: (ms, run) => {
    const timer = setTimeout(run, ms);

    return () => clearTimeout(timer);
  },
  changes(run) {
    const listening = new AbortController();
    const { signal } = listening;

    const network = (navigator as Navigator & { connection?: EventTarget & { type?: string } }).connection;
    let type = network?.type;

    window.addEventListener("online", run, { signal });
    // Told as its estimates of speed move too, which is no other network.
    network?.addEventListener("change", () => {
      if (network.type === type) return;

      type = network.type;
      run();
    }, { signal });

    return () => listening.abort();
  },
  localNetwork: async () => (await navigator.permissions.query({ name: "local-network" as PermissionName })).state
};
