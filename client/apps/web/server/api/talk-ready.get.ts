import { federationConnection } from "../utils/federation";

// Asked by another server's link page before it sends a person here: whether a talk can be joined from this server,
// and nothing else of it (docs/web.md, 「The talk of several」).
export default defineEventHandler(async (event): Promise<{ connection: "on" | "off" | "down" }> => {
  setResponseHeader(event, "cache-control", "no-store");

  return { connection: await federationConnection() };
});
