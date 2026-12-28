import { framedTalkOf, useLiveTalks } from "~/domain/live-talk-hold";

// A talk held by a page framed here counts as this page's too (docs/web.md, 「Live talk」).
export default defineNuxtPlugin(() => {
  const talks = useLiveTalks();

  window.addEventListener("message", (event) => {
    const lock = framedTalkOf(event.data, event.origin, window.location.origin);

    if (lock !== null) talks.framed(lock);
  });
});
