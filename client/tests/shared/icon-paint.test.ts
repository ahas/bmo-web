import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { isBuried, svgColours } from "../../apps/web/shared/icon-paint";

// A picture that carries its own colours is drawn as it is only where it shows on both screens, light and dark
// (docs/web.md, 「Icons come from Material Symbols」).

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

const svg = (body: string, root = ""): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" ${root}>${body}</svg>`;
const path = (paint: string): string => `<path ${paint} d="M0 0h24v24H0z"/>`;
const buried = (markup: string): boolean | null => {
  const colours = svgColours(markup);

  return colours === null ? null : isBuried(colours);
};

describe("a picture's own colours", () => {
  test.each([
    ["black", svg(path('fill="#000"'))],
    ["near black", svg(path('fill="#161614"'))],
    ["white", svg(path('fill="white"'))],
    ["no colour named", svg(path(""))],
    ["the text's colour, which a picture draws black", svg(path('fill="currentColor"'))],
    ["a colour in a style", svg(path('style="fill: #161614"'))],
    ["black under a mask of white", svg(`<mask id="m">${path('fill="#fff"')}</mask>${path('fill="#000" mask="url(#m)"')}`)]
  ])("%s is lost on a background", (_, markup) => {
    expect(buried(markup)).toBe(true);
  });

  test.each([
    ["a pale hue", svg(path('fill="#ffd54f"'))],
    ["black with white", svg(path('fill="#000"') + path('fill="#fff"'))],
    ["an unfilled shape beside a white one", svg(path("") + path('fill="#fff"'))],
    ["a fill the root gives", svg(path(""), 'fill="#6e7681"')]
  ])("%s is seen on both", (_, markup) => {
    expect(buried(markup)).toBe(false);
  });

  test.each([
    ["a gradient", svg(`<linearGradient id="g"><stop stop-color="#000"/></linearGradient>${path('fill="url(#g)"')}`)],
    ["a raster", svg('<image href="data:image/png;base64,AA=="/>')],
    ["a stylesheet", svg(`<style>path{fill:red}</style>${path("")}`)],
    ["a colour function", svg(path('fill="rgb(0,0,0)"'))]
  ])("%s is left unjudged", (_, markup) => {
    expect(svgColours(markup)).toBeNull();
  });
});
