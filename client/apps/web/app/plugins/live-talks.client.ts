import { useLiveTalks } from "~/domain/live-talk-hold";
import { deskOf } from "~/domain/talk-desk";

export default defineNuxtPlugin(() => {
  // Heard from the start, so a press knows whether another page talks (docs/web.md, 「Live talk」).
  useLiveTalks();
  // Made before any frame is, so a framed room finds its console's desk.
  deskOf(window);
});
