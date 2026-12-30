<template>
  <!-- What goes live: the items a hold waits to put up, or every commit a deployment carries, oldest first, then the
       commit itself. A commit whose subject names an item opens that item in the TODO panel. Past three entries the
       list stands folded as a long quoted message does: the first three and how many more, a press on the list opening
       it whole in place and the next closing it again, a press on an entry's link being the link's own. -->
  <div v-if="entries.length > 0 || commit !== null" class="flex flex-col gap-1">
    <div v-if="entries.length > 0" class="flex flex-col gap-1">
      <p class="flex items-center gap-2">
        <span class="min-w-0 flex-1 font-medium text-highlighted">{{ $t("deploy.label.items") }}</span>
        <span class="shrink-0 tabular-nums text-muted">{{ entries.length.toLocaleString() }}</span>
      </p>
      <div
        class="deploy-fold"
        :class="foldable ? 'deploy-fold--press' : ''"
        :role="foldable ? 'button' : undefined"
        :tabindex="foldable ? 0 : undefined"
        :aria-expanded="foldable ? unfolded : undefined"
        :aria-label="foldable ? $t(unfolded ? 'deploy.action.collapse_items' : 'deploy.action.expand_items') : undefined"
        @click="pressFold"
        @keydown.enter.space.self.prevent="toggleFold"
      >
        <component :is="settled ? MovingList : 'ul'" class="flex flex-col gap-1">
          <li v-for="entry in shownEntries" :key="entry.id" class="flex min-w-0">
            <ItemTip v-if="entry.kind === 'item'" v-slot="{ item: read, settled: known }" :id="entry.item" eager press class="flex min-w-0">
              <ULink :to="{ query: { ...route.query, todo: entry.item } }" class="flex min-w-0 items-start gap-2 text-primary" @click="emit('leave')">
                <span class="shrink-0 tabular-nums">#{{ entry.item }}</span>
                <span v-if="read !== null" class="min-w-0 break-words">{{ read.title }}</span>
                <SkeletonBar v-else-if="!known" class="h-4 w-48" />
              </ULink>
            </ItemTip>
            <ULink v-else-if="entry.one.todoId !== null" :to="{ query: { ...route.query, todo: entry.one.todoId } }" class="flex min-w-0 items-start gap-2 text-primary" @click="emit('leave')">
              <span class="shrink-0 font-mono">{{ entry.one.commit.slice(0, 12) }}</span>
              <span class="min-w-0 break-words">{{ entry.one.subject }}</span>
            </ULink>
            <span v-else class="flex min-w-0 items-start gap-2">
              <span class="shrink-0 font-mono text-muted">{{ entry.one.commit.slice(0, 12) }}</span>
              <span class="min-w-0 break-words">{{ entry.one.subject }}</span>
            </span>
          </li>
          <!-- How many more, a row of the list itself, so it folds away as the rest unfold in its place. -->
          <li v-if="foldable && !unfolded" key="rest" class="tabular-nums text-muted">{{ $t("deploy.label.rest", { n: (entries.length - FOLDED_ENTRIES).toLocaleString() }) }}</li>
        </component>
        <UIcon v-if="foldable" :name="unfolded ? 'i-material-symbols-expand-less-rounded' : 'i-material-symbols-expand-more-rounded'" class="deploy-fold-mark size-4" aria-hidden="true" />
      </div>
    </div>
    <p v-if="commit !== null" class="flex items-center gap-2">
      <span class="text-muted">{{ $t("deploy.label.commit") }}</span>
      <span class="font-mono">{{ commit.slice(0, 12) }}</span>
    </p>
  </div>
</template>

<script setup lang="ts">
import type { DeployCommit } from "#shared/types";

const props = defineProps<{
  /** The items a hold waits to put up, by their numbers. */
  items: number[];
  brings: DeployCommit[];
  commit: string | null;
  /** Whether the popover stands where it opens, from which moment the list moves its items. */
  settled: boolean;
}>();
// A link was taken, which leaves the popover.
const emit = defineEmits<{ leave: [] }>();

const route = useRoute();
const MovingList = resolveComponent("MovingList");

type Entry = { id: string; kind: "item"; item: number } | { id: string; kind: "commit"; one: DeployCommit };

const entries = computed<Entry[]>(() => [
  ...props.items.map((item) => ({ id: `item-${item}`, kind: "item" as const, item })),
  ...props.brings.map((one) => ({ id: `commit-${one.commit}`, kind: "commit" as const, one }))
]);

// How many entries the list shows while it stands folded, as a long quoted message shows its first
// lines; a list no longer than that has nothing to fold.
const FOLDED_ENTRIES = 3;
const unfolded = ref(false);
const foldable = computed(() => entries.value.length > FOLDED_ENTRIES);
const shownEntries = computed(() => (foldable.value && !unfolded.value ? entries.value.slice(0, FOLDED_ENTRIES) : entries.value));

function toggleFold(): void {
  if (foldable.value) unfolded.value = !unfolded.value;
}

// A press on the list folds or unfolds it; a press on an entry's link is the link's own.
function pressFold(event: MouseEvent): void {
  if (event.target instanceof Element && event.target.closest("a") !== null) return;

  toggleFold();
}
</script>

<style>
/* What goes up stands under a leading rule, as a quote of a message does (docs/web.md, 「Deployment in the title
   bar」); folded, the chevron in its corner says it opens, and the whole list is the press. */
.deploy-fold {
  position: relative;
  padding: 4px 24px 4px 12px;
  border-inline-start: 2px solid var(--ui-border-accented);
}

.deploy-fold--press {
  cursor: pointer;
  border-radius: var(--ui-radius);
}

.deploy-fold--press:hover {
  background-color: var(--ui-bg-elevated);
}

.deploy-fold--press:active {
  background-color: var(--ui-bg-accented);
}

/* The chevron rides in the corner, centred on the list's last line: the fold's own 4px under that line, and half of
   what the line holds past the mark. */
.deploy-fold-mark {
  position: absolute;
  inset-inline-end: 4px;
  bottom: calc(4px + (1lh - 1rem) / 2);
  color: var(--ui-text-muted);
}
</style>
