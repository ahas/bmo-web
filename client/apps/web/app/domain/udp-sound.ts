import type { UdpSaid, UdpWord } from "#shared/live-talk";

// A talk's WebRTC connection to the receiver (docs/web.md, 「Sound over UDP」): made beside the websocket, which carries
// the sound whenever this one does not stand, and tried again after it fails.

// How long a connection has to stand, from the moment it is begun.
export const UDP_CONNECT_MS = 2_000;
export const UDP_RETRY_MS = 30_000;
// How long the addresses of the device are gathered before the offer goes with those found.
const GATHER_MS = 500;
const BROKEN: ReadonlySet<string> = new Set(["disconnected", "failed", "closed"]);

export interface UdpReceiver {
  track: MediaStreamTrack;
  jitterBufferTarget?: number | null;
  getSynchronizationSources: () => readonly { rtpTimestamp: number }[];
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
  addEventListener: (type: "connectionstatechange" | "icegatheringstatechange", run: () => void) => void;
  close: () => void;
}

/** What a connection asks of the browser. */
export interface UdpBrowser {
  peer: (config: RTCConfiguration) => UdpPeer;
  after: (ms: number, run: () => void) => () => void;
  // Runs `run` each time the device's network changes; answers how to call that off.
  changes: (run: () => void) => () => void;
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
}

// The other side's words with ten milliseconds asked of each frame this side sends.
const briefly = (sdp: string): string => sdp.replace(/a=fmtp:\d+ [^\r\n]*/g, "$&\r\na=ptime:10\r\na=maxptime:10");

export function udpSound(deps: UdpSoundDeps): UdpSound {
  let stun: readonly string[] | null = null;
  let held: Connection | null = null;
  let up = false;
  let closed = false;
  let loud: (seat: number | undefined) => number = () => 1;
  let retry = (): void => {};
  let unwatch = (): void => {};

  const drop = (): void => {
    const connection = held;

    if (connection === null) return;

    held = null;
    connection.calledOff();

    for (const one of connection.played) one.stop();

    connection.peer.close();
  };
  const level = ({ played, seats }: Connection): void => played.forEach((one, line) => one.level(loud(seats.get(line))));
  const fail = (connection: Connection): void => {
    if (held !== connection) return;

    const stood = up;

    up = false;
    drop();
    deps.say({ udp: "off" });
    if (stood) deps.stood(false);
    retry = deps.after(UDP_RETRY_MS, attempt);
  };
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

    if (held === connection) deps.say({ udp: "offer", sdp: peer.localDescription!.sdp });
  };

  function attempt(): void {
    retry();

    const servers = stun!.map((server) => `stun:${server}`);
    const peer = deps.peer({ iceServers: servers.length === 0 ? [] : [{ urls: servers }], bundlePolicy: "max-bundle" });
    const lines = [peer.addTransceiver(deps.track, { direction: "sendrecv" })];

    while (lines.length < deps.lines) lines.push(peer.addTransceiver("audio", { direction: "recvonly" }));

    const played = lines.map(({ receiver }) => {
      receiver.jitterBufferTarget = 0;

      return deps.play(receiver.track);
    });
    const connection: Connection = { peer, first: lines[0]!.receiver, played, seats: new Map(), calledOff: () => {} };

    held = connection;
    level(connection);
    connection.calledOff = deps.after(UDP_CONNECT_MS, () => fail(connection));
    peer.addEventListener("connectionstatechange", () => {
      if (held !== connection) return;
      if (BROKEN.has(peer.connectionState)) return fail(connection);
      if (peer.connectionState !== "connected") return;

      connection.calledOff();
      if (up) return;

      up = true;
      deps.stood(true);
    });
    void offer(connection).catch(() => fail(connection));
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

      if (said.udp !== "answer") return fail(connection);

      void connection.peer.setRemoteDescription({ type: "answer", sdp: briefly(said.sdp) }).catch(() => fail(connection));
    },
    get up() {
      return up;
    },
    playing: () => held?.first.getSynchronizationSources()[0]?.rtpTimestamp,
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
      drop();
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
  }
};
