import { failureText } from "bmo-ui/app/domain/errors";

import { readPins, togglePin } from "./usage-pins";

// The pins as every place reads them: kept against the account on the server under the screen key `usage-pins`
// (docs/web.md, 「Usage in the title bar」), read once for the page and changed only by a press. A press shows at once
// and goes back where the server refuses it; a read that fails is no pins, and the next press writes over what the
// server holds.
const ADDRESS = "/api/tab-states/usage-pins";

let queue: Promise<void> = Promise.resolve();

export function useUsagePins() {
  const { t } = useI18n();
  const pins = useState<string[]>("usage-pins", () => []);
  const settled = useState<boolean>("usage-pins-settled", () => false);
  const reading = useState<boolean>("usage-pins-reading", () => false);
  const failure = useState<string>("usage-pins-failure", () => "");

  onMounted(async () => {
    if (settled.value || reading.value) return;

    reading.value = true;

    try {
      pins.value = readPins((await $fetch<{ state: unknown }>(ADDRESS)).state);
    } catch {
      pins.value = [];
    }

    settled.value = true;
    reading.value = false;
  });

  function toggle(key: string): void {
    failure.value = "";
    queue = queue.then(async () => {
      const before = pins.value;

      pins.value = togglePin(before, key);

      try {
        await $fetch(ADDRESS, { method: "PUT", body: { state: { pins: pins.value } } });
      } catch (error) {
        pins.value = before;
        failure.value = failureText(error, t("usage.error.pin_failed"));
      }
    });
  }

  return { pins, settled, failure, toggle };
}
