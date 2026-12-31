import { TODO_MESSAGE } from "./room-embed";

/** The item a message asks the console framing an embedded page to open: none unless the console's own origin sent
 * it, as that kind, naming an item. */
export function framedTodoOf(data: unknown, origin: string, ownOrigin: string): number | null {
  if (origin !== ownOrigin || data === null || typeof data !== "object" || !("kind" in data) || !("item" in data)) return null;
  if (data.kind !== TODO_MESSAGE || typeof data.item !== "number") return null;

  return Number.isSafeInteger(data.item) && data.item > 0 ? data.item : null;
}

// Asks for the item an embedded page hands up by its address, which opens it as a link to it does.
export function useFramedTodos(): void {
  const route = useRoute();
  const router = useRouter();

  function handed(event: MessageEvent): void {
    const item = framedTodoOf(event.data, event.origin, window.location.origin);

    if (item !== null) void router.push({ query: { ...route.query, todo: String(item) } });
  }

  onMounted(() => window.addEventListener("message", handed));
  onBeforeUnmount(() => window.removeEventListener("message", handed));
}
