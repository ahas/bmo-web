// A public or previewed plugin's SVG icon read as text, so it is drawn as an inline one is (docs/web.md, 「App
// catalogue」): asked once per hash, a failed read asked again by the next mark.
const texts = new Map<string, Promise<string | null>>();

export function svgText(sha256: string, read: () => Promise<string>): Promise<string | null> {
  let text = texts.get(sha256);

  if (text === undefined) {
    text = read().catch(() => {
      texts.delete(sha256);
      return null;
    });
    texts.set(sha256, text);
  }

  return text;
}
