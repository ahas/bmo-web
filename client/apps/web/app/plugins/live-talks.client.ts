import { framedTalkOf, useLiveTalks } from "~/domain/live-talk-hold";
import { deskOf } from "~/domain/talk-desk";

// A talk held by a page framed here counts as this page's too (docs/web.md, 「Live talk」).
export default defineNuxtPlugin(() => {
  const talks = useLiveTalks();

  // Made before any frame is, so a framed room finds its console's desk.
  deskOf(window);

  window.addEventListener("message", (event) => {
    const lock = framedTalkOf(event.data, event.origin, window.location.origin);

    if (lock !== null) talks.framed(lock);
  });
});
