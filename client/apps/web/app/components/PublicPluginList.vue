<template>
  <!-- The plugins the public lists name (docs/web.md, 「App catalogue」): a search, the filters by category and by what
       a plugin holds, the order, the adult switch and the cards a page at a time. It installs nothing: a card pressed is
       told as `pick`, so any screen choosing a plugin stands on it. -->
  <div class="flex min-w-0 flex-col gap-4">
    <div class="flex min-w-0 flex-col gap-2">
      <UInput v-model="query" icon="i-material-symbols-search" :loading="reading && items !== null" :placeholder="$t('app_catalogue.placeholder.search')" :aria-label="$t('app_catalogue.placeholder.search')" />
      <div class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <ChoiceSelect v-model="category" :items="categoryItems" value-key="value" class="min-w-0 sm:w-48" :aria-label="$t('app_catalogue.label.category')" />
        <ChoiceSelect v-if="!props.contentsFixed" v-model="contents" :items="contentItems" value-key="value" class="min-w-0 sm:w-40" :aria-label="$t('app_catalogue.label.contents')" />
        <ChoiceSelect v-model="sort" :items="sortItems" value-key="value" class="min-w-0 sm:w-36" :aria-label="$t('app_catalogue.label.sort')" />
        <USwitch v-model="adult" class="min-w-0 self-center sm:ms-auto" :label="$t('app_catalogue.label.show_adult')" />
      </div>
      <p v-if="sort === 'popular'" class="text-sm text-muted">{{ $t("app_catalogue.label.popular_by") }}</p>
    </div>

    <p v-for="source in unread" :key="source.address" role="status" class="break-words text-sm text-warning">{{ unreadLine(source) }}</p>

    <ContentSkeleton v-if="items === null && failure === ''" :rows="4" listClass="grid grid-cols-1 gap-3 sm:grid-cols-2" :label="$t('app_catalogue.status.loading')">
      <div class="flex flex-col gap-2 rounded-lg bg-elevated/40 p-4">
        <div class="flex items-center gap-3">
          <SkeletonBar class="size-8 shrink-0 rounded-md" />
          <SkeletonLine width="w-1/2" />
        </div>
        <div class="flex min-h-10 flex-col">
          <SkeletonLine width="w-full" />
          <SkeletonLine width="w-2/3" />
        </div>
        <SkeletonLine width="w-1/3" />
      </div>
    </ContentSkeleton>

    <FailedRead v-else-if="items === null" :message="failure" :reading="reading" @retry="void read()" />

    <template v-else>
      <EmptyState v-if="items.length === 0" class="py-3" :text="$t(sources.length === 0 ? 'app_catalogue.label.public_no_lists' : 'app_catalogue.label.none')" />
      <ul v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <li v-for="plugin in items" :key="plugin.repository" class="flex min-w-0">
          <button
            type="button"
            class="flex w-full min-w-0 flex-col gap-2 rounded-lg bg-elevated/40 p-4 text-start hover:bg-elevated/70 active:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            data-public-plugin
            @click="emit('pick', plugin, sourceOf(plugin))"
          >
            <span class="flex min-w-0 items-center gap-3">
              <CatalogueItemMark :app="markOf(plugin)" :picture-at="pictureAt(null, props.company)" :label="$t(KIND_WORDS[plugin.kind])" />
              <span class="min-w-0 flex-1 truncate text-base font-medium text-highlighted">{{ textOf(plugin.titles, plugin) || plugin.name }}</span>
            </span>
            <span class="line-clamp-2 min-h-10 min-w-0 break-words text-sm text-muted">{{ textOf(plugin.descriptions, plugin) }}</span>
            <span class="min-w-0 truncate font-mono text-sm text-muted">{{ plugin.repository }}</span>
            <span class="flex flex-wrap items-center gap-1">
              <UBadge color="neutral" variant="subtle" size="sm" icon="i-material-symbols-public" :label="$t('app_catalogue.label.public')" />
              <UBadge v-if="plugin.adult" color="warning" variant="subtle" size="sm" :label="$t('app_catalogue.label.adult')" />
              <UBadge v-if="props.installed.has(repositoryKey(plugin.repository))" color="neutral" variant="subtle" size="sm" icon="i-material-symbols-download-done" :label="$t('app_catalogue.label.installed')" />
            </span>
            <span class="flex min-w-0 items-center gap-2 text-sm text-muted">
              <span class="min-w-0 flex-1 truncate tabular-nums">{{ heldKinds(plugin).map((one) => `${$t(KIND_WORDS[one.kind])} ${one.count.toLocaleString()}`).join(" · ") }}</span>
              <span class="flex shrink-0 items-center gap-1 tabular-nums">
                <UIcon name="i-material-symbols-star-outline" class="size-4" :aria-label="$t('app_catalogue.label.stars')" role="img" />
                {{ plugin.stars.toLocaleString() }}
              </span>
            </span>
          </button>
        </li>
      </ul>

      <p v-if="failure !== ''" role="alert" class="text-sm text-error">{{ failure }}</p>
      <UButton v-if="cursor !== null" color="neutral" variant="ghost" class="self-center" :label="$t('app_catalogue.action.more')" :loading="reading" :disabled="reading" @click="void more()" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import { CATEGORY_FILTERS, CATEGORY_WORDS, CONTENT_FILTERS, CONTENT_WORDS, KIND_WORDS, PUBLIC_SORT_WORDS, SORTS, localized, pictureAt } from "~/domain/app-catalogue";
import { languageTag, useLanguage } from "~/domain/language";
import { heldKinds, publicQuery, repositoryKey } from "~/domain/public-plugins";

import type { CatalogueSort, CategoryFilter, ContentFilter } from "~/domain/app-catalogue";
import type { CataloguePublicPage, CataloguePublicPlugin, CataloguePublicSource } from "#shared/app-catalogue";

const props = withDefaults(
  defineProps<{
    // The company whose store the reader is in, which an administrator names.
    company?: string | null;
    // The repositories the reader has installed, as `repositoryKey` spells them.
    installed?: ReadonlySet<string>;
    // The screen holds what a plugin holds to one kind, so it offers no filter by it.
    contentsFixed?: boolean;
  }>(),
  { company: null, installed: () => new Set<string>(), contentsFixed: false }
);
const query = defineModel<string>("query", { default: "" });
const category = defineModel<CategoryFilter>("category", { default: "all" });
const contents = defineModel<ContentFilter>("contents", { default: "all" });
const sort = defineModel<CatalogueSort>("sort", { default: "popular" });
const adult = ref(false);
const emit = defineEmits<{
  pick: [plugin: CataloguePublicPlugin, source: CataloguePublicSource | null];
  read: [sources: CataloguePublicSource[]];
}>();
const { t, locale } = useI18n();
const language = useLanguage();

const items = ref<CataloguePublicPlugin[] | null>(null);
const sources = ref<CataloguePublicSource[]>([]);
const cursor = ref<string | null>(null);
const failure = ref("");
const reading = ref(false);
// Each read takes a number, and an answer a later read has passed is dropped.
let asked = 0;
let typing: ReturnType<typeof setTimeout> | undefined;

const categoryItems = computed(() => CATEGORY_FILTERS.map((value) => ({ value, label: t(CATEGORY_WORDS[value]) })));
const contentItems = computed(() => CONTENT_FILTERS.map((value) => ({ value, label: t(CONTENT_WORDS[value]) })));
const sortItems = computed(() => SORTS.map((value) => ({ value, label: t(PUBLIC_SORT_WORDS[value]) })));
const unread = computed(() => sources.value.filter((source) => source.failure !== null));

const sourceOf = (plugin: CataloguePublicPlugin) => sources.value.find((source) => source.address === plugin.source) ?? null;
const textOf = (texts: Record<string, string>, plugin: CataloguePublicPlugin) => localized(texts, locale.value, plugin.language).text;
const markOf = (plugin: CataloguePublicPlugin) => ({ kind: plugin.kind, extension: null, listing: { icon: { svg: null, name: plugin.iconName, picture: plugin.icon } } });

// A list that could not be read says when the one searched was last read, or that none ever was.
function unreadLine(source: CataloguePublicSource): string {
  const list = source.title ?? source.address;

  if (source.readAt === null) return t("app_catalogue.label.list_unread", { list });

  const time = new Date(source.readAt).toLocaleString(languageTag(language.value), { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

  return t("app_catalogue.label.list_stale", { list, time });
}

// One page of the view: the first in place of what stands, a later one after it.
async function load(after: string | null): Promise<void> {
  const mine = ++asked;
  const view = { query: query.value, category: category.value, contents: contents.value, sort: sort.value, adult: adult.value };

  reading.value = true;
  failure.value = "";

  try {
    const page = await $fetch<CataloguePublicPage>("/api/account/app-catalogue/public", {
      query: { ...publicQuery(view, after), ...(props.company === null ? {} : { company: props.company }) }
    });

    if (mine !== asked) return;

    items.value = after === null ? page.items : [...(items.value ?? []), ...page.items];
    cursor.value = page.nextCursor;
    sources.value = page.sources;
    emit("read", page.sources);
  } catch (caught) {
    if (mine !== asked) return;

    // A search that failed leaves nothing of another view standing under it.
    if (after === null) items.value = null;
    failure.value = failureText(caught, t("app_catalogue.error.public_read_failed"));
  } finally {
    if (mine === asked) reading.value = false;
  }
}

async function read(): Promise<void> {
  clearTimeout(typing);
  await load(null);
}

async function more(): Promise<void> {
  if (cursor.value !== null) await load(cursor.value);
}

watch([category, contents, sort, adult, () => props.company], () => void read());
// Words are searched once the typing rests.
watch(query, () => {
  clearTimeout(typing);
  typing = setTimeout(() => void read(), 300);
});

onMounted(() => void read());
onBeforeUnmount(() => clearTimeout(typing));
</script>
