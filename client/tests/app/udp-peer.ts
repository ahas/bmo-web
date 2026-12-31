import type { UdpBrowser, UdpPeer, UdpReceiver } from "../../apps/web/app/domain/udp-sound";

// Stand-ins for the browser's side of a connection over UDP: peers that never leave the process, and timers run by hand.

export function udpStandIn() {
  const peers: ReturnType<typeof peer>[] = [];
  let timers: { ms: number; run: () => void }[] = [];
  let changed = (): void => {};

  function peer() {
    const listeners: (() => void)[] = [];
    const sent: (MediaStreamTrack | "audio")[] = [];
    const receivers: UdpReceiver[] = [];
    let state = "new";
    let local: { sdp: string } | null = null;
    const made: UdpPeer = {
      addTransceiver(what) {
        const receiver: UdpReceiver = { track: track(), getSynchronizationSources: () => [] };

        sent.push(what);
        receivers.push(receiver);

        return { receiver };
      },
      createOffer: async () => ({ type: "offer", sdp: "offer" }),
      setLocalDescription: async (said) => void (local = { sdp: said.sdp! }),
      setRemoteDescription: async () => {},
      get localDescription() {
        return local;
      },
      iceGatheringState: "complete",
      get connectionState() {
        return state;
      },
      addEventListener: (type, run) => void (type === "connectionstatechange" && listeners.push(run)),
      close: () => void (state = "closed")
    };

    return {
      made,
      sent,
      receivers,
      get closed() {
        return state === "closed";
      },
      becomes(next: string) {
        state = next;

        for (const run of listeners) run();
      }
    };
  }

  const browser: UdpBrowser = {
    peer: () => {
      peers.push(peer());

      return peers.at(-1)!.made;
    },
    after: (ms, run) => {
      const timer = { ms, run };

      timers.push(timer);

      return () => void (timers = timers.filter((one) => one !== timer));
    },
    changes: (run) => {
      changed = run;

      return () => void (changed = () => {});
    }
  };

  return {
    browser,
    peers,
    networkChanged: () => changed(),
    // Runs every timer of this length that still stands.
    pass(ms: number) {
      const due = timers.filter((one) => one.ms === ms);

      timers = timers.filter((one) => one.ms !== ms);

      for (const one of due) one.run();
    }
  };
}

export function track(): MediaStreamTrack & { stopped: boolean } {
  const made = { enabled: true, stopped: false, stop: () => void (made.stopped = true) };

  return made as typeof made & MediaStreamTrack;
}
