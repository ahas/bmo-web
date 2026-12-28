// The page's own sounds, which an app playing the briefings holds back for (docs/phone-app.md): what a screen plays
// itself in an audio player or a video. The briefing player's element is marked as its own and is none of them.

const PAGE_PLAYERS = "[data-player]:not([data-briefing])";

// Media events do not bubble, so they are followed on their way down.
const SOUND_EVENTS = ["play", "playing", "pause", "ended", "emptied", "volumechange"] as const;

// A player taken off the page with its screen is paused then, but its pause never reaches the document, so the state is
// read on a slow beat as well.
const PAGE_SOUND_READ_MS = 500;

function audible(player: HTMLMediaElement): boolean {
  return !player.paused && !player.ended && !player.muted && player.volume > 0;
}

/** Follows the page's own sounds, telling whether one is heard whenever that may have changed; returns what stops it. */
export function followPageSound(change: (playing: boolean) => void): () => void {
  const changed = (): void => change([...document.querySelectorAll<HTMLMediaElement>(PAGE_PLAYERS)].some(audible));

  for (const event of SOUND_EVENTS) document.addEventListener(event, changed, true);

  const beat = setInterval(changed, PAGE_SOUND_READ_MS);

  return () => {
    clearInterval(beat);

    for (const event of SOUND_EVENTS) document.removeEventListener(event, changed, true);
  };
}
