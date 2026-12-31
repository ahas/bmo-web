import { windowAsks } from "../domain/asked-window";

// An address asking for a window is answered by the window, not kept as a place (docs/web.md, 「A window an address
// opens」). It runs after the sign-in's and the room place's own middleware, on the address they settled on.
export default defineNuxtRouteMiddleware((to, from) => {
  if (import.meta.server) return;

  return windowAsks(useRouter()).guard(to, from);
});
