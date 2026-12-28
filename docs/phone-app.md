# A phone app that plays the voice briefings

An app that shows the console in a web view can play the voice briefings with its own player, so it can lower music
and give way to navigation. The page hands them over through an object the app places on it, the app asks the console
for what it missed, and a push wakes it. Live talk stays in the page. A browser or an installed PWA, which places no
such object, behaves as without any of this.

Paths below stand under the console's base path. Times are epoch milliseconds, and a message id is a string of digits.

## Sign-in

- The app has no sign-in of its own. Its requests carry the web view's session cookie, and it keeps every renewed
  cookie an answer sets, handing it back to the web view.
- Only a login made with the "stay signed in" switch renews, at most once a minute, and ends 7 days after the last
  renewal. Any other ends 12 hours after the sign-in.
- **401 alone means the login ended.** 404 is something the account may not read, and 503 is a service away. Neither
  is a sign-out.

## Routes

| Route | Body or query | Answer |
|---|---|---|
| `GET /api/push` | | `configured`, `publicKey`, the account's `devices` |
| `POST /api/push` | `endpoint`, `keys: {p256dh, auth}`, `kinds`, `voice` | as `GET` |
| `DELETE /api/push` | `endpoint` | as `GET` |
| `POST /api/push/test` | | `sent`, `gone` |
| `GET /api/voice-briefing` | | `on`, `autoplay`, `devicesOffAt` (null where never switched off) |
| `GET /api/briefings/missed` | `since?` | `items`, oldest finish first |
| `GET /api/briefings/{id}` | | one briefing, with `state`: `waiting`, `done`, `failed` or `stopped` |
| `GET /api/briefings/{id}/sound` | `Range` | the sound, OGG/Opus, or WAV while some are being made |

- A briefing is `id`, `chatId`, `messageId`, `title`, `kind` (`summary` or `speech` among those handed over),
  `durationMs`, `finishedAt`. Any of `messageId`, `title` and `durationMs` may be null.
- `missed` holds the briefings a listener plays by itself that finished later than `since`, at most a day back, a day
  where `since` is absent. They are those of the rooms the account reads, without the lines of its own live talk.
- A spoken line's `messageId` may be named a moment after it finished, and `GET /api/briefings/{id}` then answers it.
  It stays null where the line was never posted.
- A briefing of a room the account does not read is answered 404, as one that does not stand.

## Push

- Register an address that takes Web Push (FCM gives one) under the console's `publicKey`, with `voice: true` and
  `kinds: []`. A body with no `kinds` subscribes the device to the console's notifications too.
- The endpoint is an `https:` address of a push service on the public internet, and the payload is sealed to `keys`
  as Web Push states.
- A voice notice is exactly `{"kind":"voice"}`: no room, no words. It is kept a day, sent with high urgency, and one
  still waiting is replaced by the next, so one notice may stand for several briefings. On each, read `missed`.
- `POST /api/push/test` reaches the device as well, with `kind: "test"` and words of its own.
- Remove the address with `DELETE /api/push` before signing out. Until then it stays that account's, and another
  account registering it is refused 409.

## The object on the page

The app places `window.bmoHost`, with `postMessage(text)` and a writable `onmessage`, before the page's scripts run.
The page uses it in the top window alone. Each side sends one JSON object as text, named by `type`; the page reads
the text from the `data` of what `onmessage` is handed. What does not read is dropped.

On Android, `addWebMessageListener("bmoHost", {the console's origin}, …)` before the first page load gives this
shape. Take messages from the main frame alone, keep the reply proxy of the page's first message to send with, and do
not use `addJavascriptInterface`, which checks no origin.

Any script of the page can read or imitate the object. Only what the page already shows goes over it, never a cookie,
a token, a push key or a briefing's words.

### Page to app

| `type` | Fields | When |
|---|---|---|
| `hello` | `v: 1`, `user`, `muted`, `autoplay`, `devicesOffAt` | signed in and the setting read; it means nothing is held, and `hush` or `hold` follows where one applies |
| `hear` | `id`, `chatId`, `messageId`, `title`, `kind`, `durationMs`, `soundAt`, `finishedAt`, `done` | at the first sound, and again once done; never one over 30 minutes old |
| `heard` | `id` | instead of `hear`: a line of the reader's own live talk, or one that comes while this page holds a live talk |
| `silence` | `chatId` or null, `at` | the briefings of a room, or of every room, were stopped |
| `hush` | `on` | a live talk stands here, or the page records a person |
| `hold` | `on` | the page itself makes a sound |
| `play`, `pause` | `id` | a press on the page's player |
| `stop` | | the player's close mark, or the page no longer signed in |
| `autoplay` | `on`, `devicesOffAt` | the setting was read again and changed |
| `mute` | `on` | this device's mute changed |

- `user` is the account's number, null for a login with none. Drop what is queued for another account.
- The page's player stands for the console's administrator alone, so `play`, `pause` and most of `stop` come from no
  one else.

### App to page

| `type` | Fields | What the page does |
|---|---|---|
| `state` | `id`, `phase`, `at`, `length`, `title`, `chatId`, `messageId` | shows it in its player; `ended` takes it down |
| `open` | `to` | goes to that path of the console |

- `phase` is `loading`, `playing`, `waiting`, `paused`, `blocked` or `ended`. `at` and `length` are seconds.
  Every field is sent, `length`, `title` and `messageId` as null where unknown. The page runs `at` on by itself while
  the phase is `playing`.
- `to` is a path under the console's base on its own origin, such as `/bmo/rooms/12?at=34`. Any other is dropped.

## Playing once

- Keep one list of played ids across push, `missed` and `hear`. `heard` counts as played.
- Read `missed` on every notice and on `hello`, since the page tells nothing of what came before it stood. Ask with
  `since` a little before the last read and drop the ids already known.
- A `hear` with `done: false` can be played as it is being made. Where no `done` follows, `GET /api/briefings/{id}`
  says whether it failed or was stopped.
- Play nothing that finished at or before `devicesOffAt`, nor anything a `silence` covers that finished at or before
  its `at`.
- Hold while `hush` or `hold` is on, and play without sound while `muted`.
- `autoplay` tells whether BMO's unasked summaries play by themselves. What `missed` and `hear` hand over is already
  narrowed by it, and a spoken line is handed over either way.
