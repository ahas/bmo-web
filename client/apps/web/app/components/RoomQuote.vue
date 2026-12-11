<template>
  <!-- The quotes taken from one message, in one card (docs/web.md, the room screen's sections on reply quotes and
       quoting passages): the bar on the leading edge, a small preview of what the message carried, who said it and the
       phrases taken from it, each keeping its line breaks and cut to a few. A message quoted several times, or one
       several passages were chosen from, names that source once. Pressing the card goes to that message; one the
       archive does not hold goes nowhere. -->
  <div
    data-quote
    :data-passage-quote="passaged ? '' : undefined"
    class="flex max-w-full min-w-0 flex-col gap-1"
  >
    <button
      type="button"
      class="flex max-w-full min-w-0 flex-col gap-1 rounded-md border-s-2 border-primary bg-default/60 py-1 ps-2 pe-3 text-start text-sm transition-colors hover:bg-default active:bg-accented disabled:cursor-default disabled:hover:bg-default/60"
      :disabled="!jumpable"
      :aria-label="label"
      @click.stop="emit('jump', first.messageId)"
    >
      <span class="flex min-w-0 items-center gap-2">
        <img
          v-if="media?.kind === 'picture'"
          :src="media.sticker ? framedAddress(imageUrl(props.chatId, first.messageId), frames) : imageUrl(props.chatId, first.messageId)"
          alt=""
          loading="lazy"
          class="size-10 shrink-0"
          :class="media.sticker ? 'object-contain' : 'rounded-sm object-cover'"
        />
        <TelegramAsset
          v-else-if="media?.kind === 'sticker'"
          class="size-10 shrink-0 object-contain"
          :attachment="media.attachment"
          :chat-id="props.chatId"
          :message-id="first.messageId"
          :fallback="found.words"
        />
        <!-- A video's first frame, as its player stands it. -->
        <video
          v-else-if="media?.kind === 'video' && media.attachment.available"
          :src="`${mediaUrl('video', props.chatId, first.messageId)}?item=${media.attachment.id}#t=0.1`"
          preload="metadata"
          muted
          playsinline
          aria-hidden="true"
          class="pointer-events-none size-10 shrink-0 rounded-sm bg-black object-cover"
        />
        <UIcon v-else-if="media !== null" :name="mediaIcon(media.kind)" class="size-5 shrink-0 text-dimmed" />

        <span class="flex min-w-0 flex-col gap-0.5">
          <span v-if="name !== ''" class="truncate font-medium" :class="jumpable ? 'text-highlighted' : 'text-muted'" :title="name">{{ name }}</span>
          <span v-if="phrase !== ''" class="truncate text-muted" :title="phrase">{{ phrase }}</span>
        </span>
      </span>

      <!-- What each quote stands: its phrase with the line breaks it was said with, and the words put on it after. -->
      <template v-for="(quote, at) in props.quotes" :key="at">
        <span v-if="phraseOf(quote) !== ''" class="line-clamp-4 whitespace-pre-wrap text-default" :title="phraseOf(quote)">{{ phraseOf(quote) }}</span>
        <span v-if="(quote.note ?? '') !== ''" class="whitespace-pre-wrap text-default" :title="quote.note">{{ quote.note }}</span>
      </template>
    </button>
  </div>
</template>

<script setup lang="ts">
import { mediaUrl } from "~/domain/player";
import { quoteText } from "~/domain/room";
import { useStickerFrames } from "~/domain/sticker-play";
import { imageUrl } from "~/domain/urls";

import { framedAddress } from "#shared/sticker-frames";

import type { ExactMessageId, Quote } from "#shared/types";
import type { QuoteMedia } from "~/domain/room";

const props = defineProps<{ quotes: Quote[]; chatId: number }>();

const emit = defineEmits<{ jump: [messageId: ExactMessageId] }>();

const { t } = useI18n();
const first = computed(() => props.quotes[0]!);
// The sender stands over the card the same for a whole reply and for passages; a passage read back from a sent message
// adds the phrase its source line names the message by, one dim line under the name. A line of the older shape names
// the id alone, so only the sender stands.
const name = computed(() => first.value.senderName ?? (first.value.source === undefined ? t("room.label.unknown_message") : ""));
const phrase = computed(() => (first.value.sourcePhrase === undefined ? "" : t("room.message.quote_phrase", { phrase: first.value.sourcePhrase })));
const passaged = computed(() => first.value.scope === "passage");
const jumpable = computed(() => first.value.senderName !== null || first.value.source !== undefined);
const label = computed(() => (name.value !== "" ? t("room.aria.go_to_quote", { name: name.value }) : t("room.aria.quote_go_to_source", { id: first.value.messageId })));
const found = computed(() => quoteText(t, first.value));
// What the answered message carried stands as a small preview only where the quote stands the whole message.
const media = computed(() => (passaged.value ? null : found.value.media));
// A sticker the answered message was sent as plays as it does in its own row (docs/web.md, the room screen's wordless messages).
const frames = useStickerFrames();

// What a quote stands as its phrase: the passage as it was chosen, or the answered message's words.
function phraseOf(quote: Quote): string {
  return quote.scope === "passage" ? quote.text : quoteText(t, quote).words;
}

// The mark a carried thing with no picture of its own stands as.
function mediaIcon(kind: Exclude<QuoteMedia["kind"], "picture">): string {
  switch (kind) {
    case "voice":
      return "i-material-symbols-mic-outline";
    case "video":
      return "i-material-symbols-video-file-outline";
    case "sticker":
      return "i-material-symbols-add-reaction-outline";
    case "file":
      return "i-material-symbols-draft-outline";
  }
}
</script>
