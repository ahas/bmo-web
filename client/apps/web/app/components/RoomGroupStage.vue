<template>
  <!-- The talk of several (docs/web.md, 「The talk of several」): over the whole window in the two large looks, in its
       place above the room in the third. Closing it only shrinks it: the talk is the page's and goes on. -->
  <UModal v-if="props.look !== 'strip'" v-model:open="open" fullscreen :title="$t('room.action.live_talk')" :content="{ onCloseAutoFocus }" :ui="{ content: 'divide-y-0' }">
    <template #content>
      <GroupTalkBody v-bind="forwarded" :look="props.look" :shrinkable="props.shrinkable" @shrink="open = false" />
    </template>
  </UModal>
  <GroupTalkBody v-else-if="open" v-bind="forwarded" :look="props.look" :shrinkable="props.shrinkable" @shrink="open = false" />
</template>

<script setup lang="ts">
import type GroupTalkBody from "./GroupTalkBody.vue";
import type { TalkLook } from "~/domain/group-talk-view";

defineOptions({ inheritAttrs: false });

// Everything but the look and whether it stands is the body's own. Attributes are typed as a bare record, so an `as`
// is the one way to say whose they are.
const attrs: object = useAttrs();
const forwarded = attrs as InstanceType<typeof GroupTalkBody>["$props"];

const props = withDefaults(defineProps<{ look: TalkLook; shrinkable?: boolean }>(), { shrinkable: true });
const open = defineModel<boolean>("open", { required: true });

// The focus is not handed back, which would raise a phone's keyboard over the room.
function onCloseAutoFocus(event: Event): void {
  event.preventDefault();
}
</script>
