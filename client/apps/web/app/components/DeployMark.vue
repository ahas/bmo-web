<template>
  <!-- A page older than the console being served: pressing loads the page again, which is the whole
       of what there is to do about it. It is the bar's own icon button at every width, its words in
       its tooltip. -->
  <UTooltip v-if="mark !== null && mark.kind === 'newer'" :text="markWords">
    <UButton class="shrink-0" :icon="mark.icon" :color="mark.tone" variant="ghost" :aria-label="markWords" @click="reload" />
  </UTooltip>

  <!-- While a deployment runs, holds the queue, or has just ended (docs/web.md, 「Deployment in
       the title bar」). The words stand beside the mark; on a short bar the mark alone, its words in
       its tooltip (docs/web.md, 「The title bar」). Pressed, what stands behind it opens. It is the
       library's own button in the mark's tone, its hover on its own shape; standing alone it is the library's square, the one
       every icon button of the bar is. Its words and its icon take the badges' darker step of that tone, so they
       read on the bar in every theme. -->
  <UPopover v-else-if="mark !== null" v-model:open="shown" :content="{ align: 'end' }" :ui="{ content: 'w-96 max-w-[calc(100vw-1rem)] p-0' }">
    <UTooltip :text="markWords" :disabled="!short">
      <UButton
        :color="mark.tone"
        variant="ghost"
        class="badge-ink min-w-0 shrink-0 tabular-nums @3xl/title-bar:shrink"
        :square="short"
        :aria-label="markWords"
      >
        <UIcon :name="mark.icon" class="size-5 shrink-0" :class="mark.spin ? 'animate-spin' : ''" />
        <span class="hidden min-w-0 truncate @3xl/title-bar:inline">{{ mark.label }}<template v-if="mark.detail !== ''"> · {{ mark.detail }}</template></span>
      </UButton>
    </UTooltip>

    <template #content>
      <div ref="body" class="flex flex-col divide-y divide-default text-sm">
        <template v-if="detailed">
          <p class="flex items-center gap-2 px-4 py-3">
            <span class="min-w-0 flex-1 text-base font-semibold text-highlighted">{{ $t("deploy.label.title") }}</span>
            <span v-if="counts !== ''" class="shrink-0 tabular-nums text-muted">{{ counts }}</span>
          </p>

          <!-- One line a deployment: the runs under way or just ended, then the hold, then those waiting their turn in
               the testbed's deployment line, the one begun first first. The list is one element from the first frame, since
               a line holds what it was opened to and read. -->
          <MovingList v-if="lanes.length > 0 || view?.hold || line.length > 0" tag="ul" class="flex flex-col divide-y divide-default">
            <li v-for="lane in lanes" :key="lane.id">
              <DeployLane
                :open="opened(lane.id, failedRun(lane.run))"
                :run="lane.run"
                :seconds="view?.stageSeconds?.[lane.run.unitName ?? '']"
                :now="now"
                :settled="settled"
                @update:open="(value) => toggled.set(lane.id, value)"
                @leave="open = false"
              />
            </li>

            <!-- The hold: opened, what goes up, the Jobs it waits for, by their items' numbers and titles, why each is
                 waited for, what the batch takes away, and the time it gives up at, said as the limit it is. -->
            <li v-if="view?.hold" key="hold">
              <UCollapsible :open="opened('hold')" @update:open="(value) => toggled.set('hold', value)">
                <button type="button" class="focus-inset flex w-full items-start gap-2 px-4 py-3 text-start transition-colors hover:bg-elevated active:bg-accented">
                  <UIcon name="i-material-symbols-hourglass-top" class="badge-ink mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                  <span class="shrink-0 font-semibold text-highlighted">{{ $t("deploy.status.hold") }}</span>
                  <span class="badge-ink min-w-0 flex-1 text-end break-words text-warning">{{ holdWaits($t, view.hold) }}</span>
                </button>
                <template #content>
                  <div class="flex flex-col gap-3 pe-4 ps-10 pt-1 pb-3">
                    <DeployCarried :items="items" :brings="[]" :commit="null" :settled="settled" @leave="open = false" />
                    <div v-if="view.hold.waitingOn === null || view.hold.waitingOn.length > 0 || (view.hold.waitingFor ?? []).length > 0" class="flex flex-col gap-1">
                      <p class="font-medium text-highlighted">{{ $t("todo.label.deploy_hold_jobs") }}</p>
                      <ul v-if="(view.hold.waitingFor ?? []).length > 0" class="flex flex-col gap-1">
                        <li v-for="item in view.hold.waitingFor" :key="item" class="flex min-w-0">
                          <ItemTip v-slot="{ item: read, settled: known }" :id="item" eager press class="flex min-w-0">
                            <ULink :to="{ query: { ...route.query, todo: item } }" class="flex min-w-0 items-start gap-2 text-primary" @click="open = false">
                              <span class="shrink-0 tabular-nums">#{{ item }}</span>
                              <span v-if="read !== null" class="min-w-0 break-words">{{ read.title }}</span>
                              <SkeletonBar v-else-if="!known" class="h-4 w-48" />
                            </ULink>
                          </ItemTip>
                        </li>
                      </ul>
                      <p v-if="view.hold.waitingOn === null" class="text-muted">{{ $t("todo.status.unreadable") }}</p>
                      <p v-for="reason in view.hold.waitingOn ?? []" :key="reason" class="font-mono break-words text-muted">{{ reason }}</p>
                    </div>
                    <div v-if="view.hold.breaks === null || view.hold.breaks.length > 0" class="flex flex-col gap-1">
                      <p class="font-medium text-highlighted">{{ $t("todo.label.deploy_hold_breaks") }}</p>
                      <p v-if="view.hold.breaks === null" class="text-muted">{{ $t("todo.status.unreadable") }}</p>
                      <p v-for="broken in view.hold.breaks ?? []" :key="broken" class="font-mono break-words">{{ broken }}</p>
                    </div>
                    <p class="tabular-nums">{{ holdLimit($t, view.hold) }}</p>
                  </div>
                </template>
              </UCollapsible>
            </li>

            <li v-for="(one, index) in line" :key="one.unit">
              <UCollapsible v-if="one.commit !== null || one.brings.length > 0" :open="opened(`line-${one.unit}`)" @update:open="(value) => toggled.set(`line-${one.unit}`, value)">
                <button type="button" class="focus-inset flex w-full items-center gap-2 px-4 py-3 text-start transition-colors hover:bg-elevated active:bg-accented">
                  <UIcon name="i-material-symbols-radio-button-unchecked" class="size-4 shrink-0 text-muted" aria-hidden="true" />
                  <span class="min-w-0 flex-1 truncate font-semibold text-muted">{{ one.unitName }}</span>
                  <span class="shrink-0 text-muted">{{ placeWords(index) }}</span>
                  <span class="shrink-0 tabular-nums text-muted">{{ spanClock($t, Math.max(0, (now - one.since) / 1000)) }}</span>
                </button>
                <template #content>
                  <div class="pe-4 ps-10 pt-1 pb-3">
                    <DeployCarried :items="[]" :brings="one.brings" :commit="one.commit" :settled="settled" @leave="open = false" />
                  </div>
                </template>
              </UCollapsible>
              <!-- empty-line: no empty place but the same waiting line, not pressable where it has nothing to open. -->
              <div v-else class="flex w-full items-center gap-2 px-4 py-3">
                <UIcon name="i-material-symbols-radio-button-unchecked" class="size-4 shrink-0 text-muted" aria-hidden="true" />
                <span class="min-w-0 flex-1 truncate font-semibold text-muted">{{ one.unitName }}</span>
                <span class="shrink-0 text-muted">{{ placeWords(index) }}</span>
                <span class="shrink-0 tabular-nums text-muted">{{ spanClock($t, Math.max(0, (now - one.since) / 1000)) }}</span>
              </div>
            </li>
          </MovingList>

          <div v-if="view?.hold || newer" class="flex justify-end gap-2 px-4 py-3">
            <UButton v-if="view?.hold" class="xl:hidden" color="neutral" variant="outline" size="sm" :label="$t('todo.action.open_todo')" @click="openTodo" />
            <UButton v-if="view?.hold" color="warning" variant="soft" size="sm" :loading="releasing" :label="$t('todo.action.release_hold')" @click="releaseHold" />
            <UButton v-if="newer" color="primary" variant="ghost" size="sm" :icon="DEPLOY_ICON" :label="$t('deploy.action.reload')" @click="reload" />
          </div>
        </template>
      </div>
    </template>
  </UPopover>
</template>

<script setup lang="ts">
import { DEPLOY_ICON, deployLanes, deployMarkOf, failedRun, holdLimit, holdWaits, laneIdentity } from "~/domain/deploy";
import { useIsland } from "bmo-ui/app/domain/island";
import { useConfirm } from "~/domain/confirm";
import { useTitleBarShort } from "~/domain/title-bar";
import { useDeployEvents } from "~/domain/events";
import { spanClock } from "bmo-ui/app/domain/time";
import { countText } from "~/domain/numbers";

import type { DeployView } from "#shared/types";

const { t } = useI18n();
const route = useRoute();
const short = useTitleBarShort();
// Whether the popover stands open: shared, so the TODO panel's band for the hold opens this one
// rather than a window of its own.
const open = useState<boolean>("deploy-open", () => false);
// A screen the router keeps set aside keeps its mark, which then hangs from nothing on the screen:
// only the mark of the screen standing shows the shared state, so one popover opens at a time.
const standing = ref(true);
const shown = computed({
  get: () => open.value && standing.value,
  set: (value: boolean) => {
    open.value = value;
  }
});

onActivated(() => (standing.value = true));
onDeactivated(() => (standing.value = false));

// Whether the open popover stands where it opens and has finished growing, from which moment its lists move their
// items (docs/web.md, 「Floating things」). The popover is drawn once before it is placed, then placed and grown; a
// list moving its items through that would carry them in from where it was first drawn.
const body = useTemplateRef<HTMLElement>("body");
const settled = ref(false);

watch(shown, async (now) => {
  settled.value = false;

  if (!now) return;

  await nextTick();
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

  const content = body.value?.parentElement ?? null;

  await Promise.all((content?.getAnimations() ?? []).map((animation) => animation.finished.catch(() => undefined)));

  if (shown.value) settled.value = true;
});

const todoOpen = useState<boolean>("todo-open", () => false);
const island = useIsland(t);
const askFirst = useConfirm();
const releasing = ref(false);

// The build this page was loaded from, which the console server's own is compared with.
const pageRelease = useRuntimeConfig().app.buildId;

const { data: view, refresh } = useFetch<DeployView>("/api/deploy", { key: "deploy", lazy: true, server: false });

// Read again on the console's word that the deployment moved, and whenever the stream opens: the
// stream that opens after bmo-web's restart is the first to hear the new release.
useDeployEvents(() => {
  void refresh();
});

// The clock the elapsed time, the line's waits and an ending's two minutes are read against, moved each second while a
// run, a hold, the line or an ending stands, and still otherwise.
const now = ref(Date.now());
let ticking: ReturnType<typeof setInterval> | null = null;

const lanes = computed(() => deployLanes(view.value, now.value).map((run) => ({ id: laneIdentity(run), run })));
const line = computed(() => view.value?.line ?? []);
const moving = computed(() => (view.value?.hold ?? null) !== null || line.value.length > 0 || lanes.value.length > 0);

watch(
  moving,
  (going) => {
    if (going && ticking === null) {
      now.value = Date.now();
      ticking = setInterval(() => (now.value = Date.now()), 1_000);
    } else if (!going && ticking !== null) {
      clearInterval(ticking);
      ticking = null;
    }
  },
  { immediate: true }
);

onScopeDispose(() => {
  if (ticking !== null) clearInterval(ticking);
});

const mark = computed(() => deployMarkOf(t, view.value ?? null, pageRelease, now.value));
const markWords = computed(() => (mark.value === null ? "" : mark.value.detail === "" ? mark.value.label : `${mark.value.label} · ${mark.value.detail}`));
const detailed = computed(() => view.value?.detailed === true);
const newer = computed(() => view.value !== null && view.value !== undefined && view.value.release !== pageRelease);
// The items the commits a hold waits to put live carry; the progress record names none.
const items = computed(() => view.value?.hold?.commits.flatMap((one) => (one.todoId === null ? [] : [one.todoId])) ?? []);
// How many go and how many wait their turn, beside the popover's title; none of either is not said.
const counts = computed(() => {
  const going = lanes.value.filter((lane) => lane.run.phase === "running").length;
  const said = [
    going > 0 ? t("deploy.label.going", { n: countText(going) }) : "",
    line.value.length > 0 ? t("deploy.label.queued", { n: countText(line.value.length) }) : ""
  ];

  return said.filter((part) => part !== "").join(" · ");
});

// A waiting deployment's place in the line, the first to go being the next.
function placeWords(index: number): string {
  return index === 0 ? t("deploy.label.next") : t("deploy.label.place", { n: countText(index + 1) });
}

// The lines a reader opened or closed; any other stands closed, but a failed run's, which opens by itself. Each
// opening of the popover starts afresh.
const toggled = ref(new Map<string, boolean>());

function opened(key: string, unasked = false): boolean {
  return toggled.value.get(key) ?? unasked;
}

watch(shown, (now) => {
  if (now) toggled.value.clear();
});

// A popover left open on a mark that has gone closes with it.
watch(mark, (shown) => {
  if (shown === null || shown.kind === "newer") open.value = false;
});

function reload(): void {
  reloadNuxtApp({ force: true });
}

function openTodo(): void {
  open.value = false;
  todoOpen.value = true;
}

// Letting the hold go, asked first with what it does: the batch stays waiting, and the queue moves.
async function releaseHold(): Promise<void> {
  const taken = await askFirst({
    title: t("todo.message.release_hold_confirm"),
    effect: t("todo.message.release_hold_effect"),
    confirm: t("todo.action.release_hold")
  });

  if (!taken) return;

  releasing.value = true;

  try {
    await $fetch("/api/deploy-hold-release", { method: "POST" });
    await refresh();
  } catch (error) {
    island.fail(error, t("todo.error.hold_release_failed"));
  } finally {
    releasing.value = false;
  }
}
</script>
