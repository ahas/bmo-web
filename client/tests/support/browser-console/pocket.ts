// The tool host's stand-in: the marketplace it serves the console. Its plugins are the personas' (./personas.ts), and
// each call is named on the harness's output, so a run shows the screens were served by this road.

import { answerPersonas } from "./personas";
import type { UnitAnswer } from "./state";

let lists = { lists: [{ address: "https://github.com/owner/plugin-list", on: true }], blocked: [] as string[] };

export const pocketUnit: UnitAnswer = async (path, request) => {
  if (!path.startsWith("/catalogue")) return null;

  console.log(`pocket stand-in: ${request.method} ${path}`);

  if (path === "/catalogue-promotions") return Response.json({ items: [] });
  if (path === "/catalogue-lists") {
    if (request.method === "PUT") lists = (await request.json()) as typeof lists;

    return Response.json(lists);
  }

  return await answerPersonas(path, request);
};
