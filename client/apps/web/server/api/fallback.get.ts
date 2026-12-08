import type { FallbackView } from "#shared/types";

// The Claude accounts as the agency answers them (the agency's `docs/api.md`, 「providers, models and model files」),
// in the order the Claude Code entry walks them. An answer that names no account list is refused, never stood in
// for. No credential is in the agency's answer and so none is in this one — a key that reached the browser would be
// a key in a page's memory and in whatever cached it.
export default defineEventHandler(async (event): Promise<FallbackView> => {
  await requireUserSession(event);

  // The agency's generated schema leaves the answer untyped.
  const fallback = (await agencyCall(agency(event).GET("/fallback"))) as Partial<FallbackView>;

  return fallbackViewOf(fallback, "GET /fallback");
});
