import { windowAsks } from "~/domain/asked-window";

// The address a page is loaded at is read once the app stands, so the server draws it untouched.
export default defineNuxtPlugin((nuxtApp) => {
  const asks = windowAsks(useRouter());

  nuxtApp.hook("app:mounted", () => void asks.openFromAddress());
});
