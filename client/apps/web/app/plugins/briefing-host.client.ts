import { briefingHostState } from "~/domain/briefing";
import { hostChannel } from "~/domain/briefing-host";

// Said before anything mounts, so the voice service's player stands down where a phone app plays the briefings
// (docs/phone-app.md).
export default defineNuxtPlugin(() => {
  briefingHostState().value = hostChannel() !== null;
});
