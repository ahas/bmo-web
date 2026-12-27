import { failureText } from "bmo-ui/app/domain/errors";

import { playAlone } from "./player";

// A voice's sample played where it is chosen or listed: one at a time, a press on the sounding one stopping it.

export function useSamplePlayer(failed: (reason: string) => void) {
  const { t } = useI18n();
  const current = ref<string | null>(null);
  const loading = ref<string | null>(null);
  let element: HTMLAudioElement | null = null;
  let address = "";

  function stop(): void {
    element?.pause();
    element?.remove();
    element = null;
    if (address !== "") URL.revokeObjectURL(address);
    address = "";
    current.value = null;
    loading.value = null;
  }

  async function toggle(voiceName: string): Promise<void> {
    const again = voiceName === current.value || voiceName === loading.value;

    stop();
    if (again) return;

    // Made in the press, which is when a phone allows sound.
    const player = new Audio();

    player.dataset.player = "";
    player.hidden = true;
    document.body.append(player);
    player.load();
    element = player;
    loading.value = voiceName;

    try {
      const sound = await $fetch<Blob>(`/api/account/personal-voices/${voiceName}/sample`);

      if (element !== player) return;

      address = URL.createObjectURL(sound);
      player.src = address;
      player.onended = stop;
      playAlone(player, document.querySelectorAll<HTMLMediaElement>("[data-player]"));
      await player.play();
      if (element !== player) return;

      current.value = voiceName;
      loading.value = null;
    } catch (error) {
      if (element !== player) return;

      stop();
      failed(failureText(error, t("personal_voices.error.sample_failed")));
    }
  }

  onScopeDispose(stop);

  return { current, loading, toggle, stop };
}
