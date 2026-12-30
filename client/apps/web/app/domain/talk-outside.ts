// A live talk's window outside the browser, where it has Document Picture-in-Picture (docs/web.md, 「Live talk」). The
// window starts as an empty document, so the console's styles are carried into it.

interface PictureInPicture {
  requestWindow(size: { width: number; height: number }): Promise<Window>;
}

declare global {
  interface Window {
    documentPictureInPicture?: PictureInPicture;
  }
}

const SIZE = { width: 340, height: 72 };
const STYLES = 'style, link[rel="stylesheet"]';

// Copies the styles standing and those added later, each in its place among the others, since their order settles
// which wins. The answer stops the watch.
function dress(from: Document, to: Document): () => void {
  const copies = new Map<Node, Element>();

  function copy(node: Node): void {
    if (!(node instanceof Element) || !node.matches(STYLES)) return;

    const copied = to.importNode(node, true);

    if (node instanceof HTMLLinkElement) copied.setAttribute("href", node.href);

    let after = node.nextSibling;

    while (after !== null && !copies.has(after)) after = after.nextSibling;

    to.head.insertBefore(copied, after === null ? null : copies.get(after)!);
    copies.set(node, copied);
  }

  for (const name of ["class", "lang", "dir"]) {
    const value = from.documentElement.getAttribute(name);

    if (value !== null) to.documentElement.setAttribute(name, value);
  }

  from.head.querySelectorAll(STYLES).forEach(copy);

  const watch = new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach(copy)));

  watch.observe(from.head, { childList: true });

  return () => watch.disconnect();
}

/** The outside window of the calling component: `body` is where to draw while it stands, `offered` whether it can be
 * asked for. It closes with the component. */
export function useTalkOutside() {
  const body = shallowRef<HTMLElement | null>(null);
  const offered = ref(window.documentPictureInPicture !== undefined);
  let held: { window: Window; undress: () => void } | null = null;
  let gone = false;

  function left(): void {
    held?.undress();
    held = null;
    body.value = null;
  }

  function close(): void {
    held?.window.close();
    left();
  }

  // Asked within the press, which the browser requires.
  function open(): void {
    window.documentPictureInPicture?.requestWindow(SIZE).then(
      (opened) => {
        if (gone) return opened.close();

        held = { window: opened, undress: dress(document, opened.document) };
        opened.addEventListener("pagehide", left, { once: true });
        body.value = opened.document.body;
      },
      (error: unknown) => {
        console.warn("talk window outside the browser:", error);
        offered.value = false;
      }
    );
  }

  onBeforeUnmount(() => {
    gone = true;
    close();
  });

  return { body, offered, open, close };
}
