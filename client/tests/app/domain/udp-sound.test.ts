import { expect, test } from "bun:test";

import { UDP_CONNECT_MS, UDP_RETRY_MS, UDP_STATS_MS, udpSound } from "../../../apps/web/app/domain/udp-sound";
import { track, udpStandIn } from "../udp-peer";

import type { UdpWord } from "../../../apps/web/shared/live-talk";

function connection() {
  const stand = udpStandIn();
  const said: UdpWord[] = [];
  const microphone = track();
  const stood: boolean[] = [];
  const sound = udpSound({ ...stand.browser, track: microphone, lines: 2, jitterMs: 150, play: () => ({ stop: () => {}, level: () => {} }), say: (word) => said.push(word), stood: (up) => stood.push(up) });
  const settle = () => new Promise((done) => setImmediate(done));

  return { ...stand, said, stood, microphone, sound, settle };
}

test("a connection not standing in time is given up, and why is said after it is off", async () => {
  const { sound, said, peers, pass, answers, settle } = connection();

  answers([
    { id: "p", type: "candidate-pair", localCandidateId: "l", remoteCandidateId: "r", requestsSent: 6 },
    { id: "l", type: "local-candidate" },
    { id: "r", type: "remote-candidate", address: "203.0.113.7" }
  ]);

  sound.start([]);
  sound.start([]);
  await settle();
  expect(said).toEqual([{ udp: "offer", sdp: "offer" }]);
  expect(peers.length).toBe(1);
  pass(UDP_CONNECT_MS);
  expect(sound.up).toBe(false);
  expect(said.at(-1)).toEqual({ udp: "off" });
  await settle();
  expect(peers[0]!.closed).toBe(true);
  expect(said.at(-1)).toMatchObject({ udp: "failed", stage: "no-answer", answerMs: null, localNetwork: "prompt", pairs: [{ local: null, remote: "public", sent: 6, answered: 0, asked: 0 }] });
});

test("each failure is said with where it stopped, and one whose statistics never come is still closed and tried again", async () => {
  const { sound, said, peers, pass, answers, settle } = connection();
  const stages = () => said.flatMap((word) => (word.udp === "failed" ? [word.stage] : []));

  sound.start([]);
  await settle();
  sound.told({ udp: "none" });
  await settle();
  pass(UDP_RETRY_MS);
  await settle();
  sound.told({ udp: "answer", sdp: "answer" });
  pass(UDP_CONNECT_MS);
  await settle();
  pass(UDP_RETRY_MS);
  await settle();
  peers[2]!.becomes("connected");
  answers(undefined);
  peers[2]!.becomes("failed");
  await settle();
  expect(peers[2]!.closed).toBe(false);
  pass(UDP_STATS_MS);
  await settle();
  expect(peers[2]!.closed).toBe(true);
  expect(stages()).toEqual(["none", "no-connection", "broke"]);
  expect(said.at(-1)).toMatchObject({ pairs: null });
  pass(UDP_RETRY_MS);
  expect(peers.length).toBe(4);
});

test("a step the browser refuses is said once, after the connection is off, with the error's name", async () => {
  const { sound, said, peers, pass, refuses, settle } = connection();

  refuses({ step: "offer", name: "NotSupportedError" });
  sound.start([]);
  await settle();
  refuses({ step: "answer", name: "InvalidAccessError" });
  pass(UDP_RETRY_MS);
  await settle();
  sound.told({ udp: "answer", sdp: "answer" });
  await settle();
  expect(said).toMatchObject([
    { udp: "off" },
    { udp: "failed", stage: "offer-failed", error: "NotSupportedError" },
    { udp: "offer" },
    { udp: "off" },
    { udp: "failed", stage: "answer-refused", error: "InvalidAccessError" }
  ]);
  expect(said.length).toBe(5);
  expect(peers.map((peer) => peer.closed)).toEqual([true, true]);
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
  await settle();
  expect(peers[0]!.closed).toBe(true);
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
  const sound = udpSound({ ...stand.browser, track: track(), lines: 2, jitterMs: 150, play, say: () => {}, stood: () => {} });
  let deafened = false;

  sound.levels((seat) => (deafened ? 0 : seat === 7 ? 0.5 : 1));
  sound.start([]);
  sound.told({ udp: "seat", line: 1, seat: 7 });
  expect(gains).toEqual([1, 0.5]);
  deafened = true;
  sound.levels((seat) => (deafened ? 0 : seat === 7 ? 0.5 : 1));
  expect(gains).toEqual([0, 0]);
});
