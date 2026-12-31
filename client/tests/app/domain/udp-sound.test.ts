import { expect, test } from "bun:test";

import { UDP_CONNECT_MS, UDP_RETRY_MS, udpSound } from "../../../apps/web/app/domain/udp-sound";
import { track, udpStandIn } from "../udp-peer";

import type { UdpWord } from "../../../apps/web/shared/live-talk";

function connection() {
  const stand = udpStandIn();
  const said: UdpWord[] = [];
  const microphone = track();
  const stood: boolean[] = [];
  const sound = udpSound({ ...stand.browser, track: microphone, lines: 2, play: () => ({ stop: () => {}, level: () => {} }), say: (word) => said.push(word), stood: (up) => stood.push(up) });
  const settle = () => new Promise((done) => setImmediate(done));

  return { ...stand, said, stood, microphone, sound, settle };
}

test("a connection not standing within two seconds is given up, and the sound stays on the websocket", async () => {
  const { sound, said, peers, pass, settle } = connection();

  sound.start([]);
  sound.start([]);
  await settle();
  expect(said).toEqual([{ udp: "offer", sdp: "offer" }]);
  expect(peers.length).toBe(1);
  pass(UDP_CONNECT_MS);
  expect([sound.up, peers[0]!.closed]).toEqual([false, true]);
  expect(said.at(-1)).toEqual({ udp: "off" });
});

test("a connection that breaks is told of once and made again, after a while or as the network changes", async () => {
  const { sound, said, stood, peers, pass, networkChanged, settle } = connection();

  sound.start([]);
  await settle();
  peers[0]!.becomes("connected");
  expect(sound.up).toBe(true);
  pass(UDP_CONNECT_MS);
  expect(sound.up).toBe(true);
  peers[0]!.becomes("disconnected");
  peers[0]!.becomes("failed");
  expect(sound.up).toBe(false);
  expect(said.filter((word) => word.udp === "off").length).toBe(1);
  expect(stood).toEqual([true, false]);
  pass(UDP_RETRY_MS);
  expect(peers.length).toBe(2);
  peers[1]!.becomes("failed");
  networkChanged();
  expect(peers.length).toBe(3);
  // The wait the change cut short does not make another.
  pass(UDP_RETRY_MS);
  expect(peers.length).toBe(3);
  expect(stood).toEqual([true, false]);
});

test("a closed connection is not made again", async () => {
  const { sound, peers, pass, networkChanged, microphone, settle } = connection();

  sound.start([]);
  await settle();
  peers[0]!.becomes("failed");
  sound.close();
  pass(UDP_RETRY_MS);
  networkChanged();
  sound.start([]);
  expect(peers.length).toBe(1);
  expect(microphone.stopped).toBe(true);
});

test("each line is played as loud as the seat it is told to carry, a line told of nothing as any seat is", async () => {
  const stand = udpStandIn();
  const gains: number[] = [1, 1];
  let lines = 0;
  const play = () => {
    const line = lines++;

    return { stop: () => {}, level: (gain: number) => void (gains[line] = gain) };
  };
  const sound = udpSound({ ...stand.browser, track: track(), lines: 2, play, say: () => {}, stood: () => {} });
  let deafened = false;

  sound.levels((seat) => (deafened ? 0 : seat === 7 ? 0.5 : 1));
  sound.start([]);
  sound.told({ udp: "seat", line: 1, seat: 7 });
  expect(gains).toEqual([1, 0.5]);
  deafened = true;
  sound.levels((seat) => (deafened ? 0 : seat === 7 ? 0.5 : 1));
  expect(gains).toEqual([0, 0]);
});
