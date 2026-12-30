import { describe, expect, test } from "bun:test";

import { ownServerBases, talkLinkIn } from "../../apps/web/shared/talk-link";

const TOKEN = "5a".repeat(32);
const LINK = `https://talk.example.test/bmo/talk/${TOKEN}`;

describe("the talk link in words", () => {
  test("is found in pasted, shared and scheme-handed words, without its query and fragment", () => {
    for (const words of [LINK, `Join us: ${LINK}.`, `web+bmotalk:${LINK}`, `https://other.example.test/a ${LINK}?from=x#y`]) {
      expect(talkLinkIn(words), words).toEqual({ link: LINK, base: "https://talk.example.test/bmo/", token: TOKEN, host: "talk.example.test" });
    }
  });

  test("is plain http on this machine alone", () => {
    for (const host of ["localhost:3000", "127.0.0.1"]) expect(talkLinkIn(`http://${host}/talk/${TOKEN}`)?.base, host).toBe(`http://${host}/`);
    expect(talkLinkIn(`http://talk.example.test/talk/${TOKEN}`)).toBeNull();
  });

  test("is no address that names a user, another path or another token", () => {
    for (const words of [
      `https://someone@talk.example.test/talk/${TOKEN}`,
      `https://talk.example.test/talk/${TOKEN}/more`,
      `https://talk.example.test/join/${TOKEN}`,
      `https://talk.example.test/talk/${TOKEN.slice(1)}`,
      `https://talk.example.test/talk/${TOKEN.toUpperCase()}`,
      `https://other.example.test/?to=${LINK}`,
      `javascript:alert(1)//talk/${TOKEN}`
    ]) {
      expect(talkLinkIn(words), words).toBeNull();
    }
  });
});

describe("the bases a typed server address may stand for", () => {
  test("are the path typed, each above it, the root and the default base, https where none is said", () => {
    expect(ownServerBases(" console.example.test:8443/a/b?c=1 ")).toEqual(
      ["a/b/", "a/", "", "bmo/"].map((path) => `https://console.example.test:8443/${path}`)
    );
    expect(ownServerBases("http://console.example.test/bmo/")).toEqual(["http://console.example.test/bmo/", "http://console.example.test/"]);
  });

  test("are none for words that are no web address", () => {
    for (const words of ["", "https://", "ftp://console.example.test", "javascript:alert(1)", "someone@console.example.test", "two words"]) {
      expect(ownServerBases(words), words).toEqual([]);
    }
  });
});
