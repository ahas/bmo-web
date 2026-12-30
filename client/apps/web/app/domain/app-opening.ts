// An app that opens takes the browser's focus or hides the page; where neither happens within a few seconds, the app
// is taken as not there.
const OPEN_WAIT_MS = 2500;

/** Calls `notOpened` where following an app's link left this page in front; answers the watch's end. */
export function watchAppOpening(notOpened: () => void): () => void {
  let left = false;
  const leave = () => (left = true);
  const end = () => {
    clearTimeout(watch);
    window.removeEventListener("blur", leave);
    document.removeEventListener("visibilitychange", leave);
  };
  const watch = setTimeout(() => {
    end();
    if (!left && document.visibilityState === "visible") notOpened();
  }, OPEN_WAIT_MS);

  window.addEventListener("blur", leave, { once: true });
  document.addEventListener("visibilitychange", leave, { once: true });

  return end;
}
