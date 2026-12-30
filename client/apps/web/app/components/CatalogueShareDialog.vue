<template>
  <!-- A plugin of the reader's own items shared into their company's marketplace, or its listing edited (docs/web.md,
       「App catalogue」). A share stands in three tabs: what it holds, picked from their apps, MCP servers, skills, personas and voices, a persona's words edited before they are sent;
       how it is presented; and whom it is shared with. A new version opens with what the last one held. An edit of the
       listing shows that tab alone and makes no version. -->
  <SettingsDialog v-model:open="open" :title="$t(title)" :description="target === null ? undefined : (target.titles[locale] ?? target.title)" :dirty="dirty">
    <div class="flex min-w-0 flex-col gap-4">
      <ContentSkeleton v-if="catalogue === null && failure === ''" :rows="3" listClass="flex flex-col gap-3" :label="$t('app_catalogue.status.loading')">
        <SkeletonLine width="w-1/3" />
      </ContentSkeleton>

      <FailedRead v-else-if="catalogue === null" :message="failure" :reading="reading" @retry="void read()" />

      <DialogTabs v-else v-model="tab" :tabs="tabs" :aria-label="$t(title)">
        <template #contents>
          <div class="flex min-w-0 flex-col gap-2">
            <p v-for="one in readFailures" :key="one" role="alert" class="text-sm text-error">{{ one }}</p>
            <p v-if="unreached" class="break-keep text-sm text-warning">{{ $t("app_catalogue.message.share_unreached") }}</p>
            <PickList :model-value="picked" :items="itemChoices" :label="$t('app_catalogue.label.tab_contents')" :disabled="busy" @update:model-value="(next) => (picked = next)" />
            <UFormField v-for="persona in pickedPersonas" :key="persona.name" :label="$t('app_catalogue.label.persona_of', { name: persona.title })" :description="$t('app_catalogue.message.persona_personal')">
              <GrowingTextarea :model-value="personaOf(persona.name)" class="w-full" :rows="4" :disabled="busy" @update:model-value="(words) => (written[persona.name] = String(words))" />
            </UFormField>
          </div>
        </template>
        <template #listing>
          <div class="flex min-w-0 flex-col gap-4">
            <UFormField v-if="props.mode === 'share'" :label="$t('app_catalogue.label.plugin_name')" :help="target === null ? $t('app_catalogue.label.plugin_name_hint') : undefined" :error="nameFault">
              <UInput v-model="name" class="w-full font-mono" autocomplete="off" autocapitalize="off" spellcheck="false" :disabled="target !== null || busy" />
            </UFormField>
            <UFormField :label="$t(LISTING_WORDS.name)">
              <UInput v-model="form.title" class="w-full" :disabled="busy" />
            </UFormField>
            <UFormField :label="$t(LISTING_WORDS.summary)">
              <UInput v-model="form.description" class="w-full" :disabled="busy" />
            </UFormField>
            <UFormField :label="$t(LISTING_WORDS.category)">
              <ChoiceSelect v-model="form.category" :items="categoryItems" value-key="value" class="w-full" :disabled="busy" />
            </UFormField>
            <UFormField :label="$t(LISTING_WORDS.details)">
              <GrowingTextarea v-model="form.details" class="w-full" :rows="4" :disabled="busy" />
            </UFormField>
            <UFormField :label="$t(LISTING_WORDS.icon)" :error="iconRefusal === '' ? undefined : iconRefusal">
              <div class="flex min-w-0 items-center gap-2">
                <span v-if="form.svg === '' && form.iconPicture !== null" class="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-elevated/60">
                  <img :src="formPictureSource(form.iconPicture, keptAt)" :alt="$t(LISTING_WORDS.icon)" class="size-8 object-contain" />
                </span>
                <CatalogueItemMark v-else :app="iconPreview" :label="$t(LISTING_WORDS.icon)" />
                <span class="flex-1" />
                <UButton v-if="form.svg !== '' || form.iconName !== null || form.iconPicture !== null" color="neutral" variant="ghost" :label="$t('common.action.delete')" :disabled="busy" @click="removeIcon" />
                <UButton color="neutral" variant="outline" icon="i-material-symbols-upload" :label="$t('app_catalogue.action.choose_icon')" :disabled="busy" @click="chooser?.click()" />
                <input ref="chooser" type="file" :accept="PICTURE_ACCEPT" hidden :aria-label="$t('app_catalogue.action.choose_icon')" @change="chooseIcon" />
              </div>
            </UFormField>
            <CataloguePictureField v-model="form.pictures" :kept-at="keptAt" :bytes="chosenBytes([form.iconPicture])" :disabled="busy" />
            <UFormField v-for="key in LINK_KEYS" :key="key" :label="$t(LINK_WORDS[key])" :error="broken.includes(key) ? $t('app_catalogue.message.link_https') : undefined">
              <UInput v-model="form.links[key]" type="url" class="w-full" placeholder="https://" :disabled="busy" />
            </UFormField>
          </div>
        </template>
        <template #targets>
          <div class="flex flex-col gap-3">
            <PickList :model-value="scopes" :items="scopeItems" :label="$t('app_catalogue.label.targets')" :disabled="busy" @update:model-value="(next) => (scopes = next)" />
          </div>
        </template>
      </DialogTabs>

      <p v-if="refusal !== ''" role="alert" class="text-sm text-error">{{ refusal }}</p>
    </div>

    <template #footer="{ close }">
      <MissingLine id="catalogue-share-missing" :lines="missing" />
      <UButton color="neutral" variant="ghost" :label="$t('common.action.cancel')" :disabled="busy" @click="close" />
      <UButton
        :label="$t(props.mode === 'share' ? 'app_catalogue.action.share' : 'common.action.save')"
        :loading="busy"
        :disabled="catalogue === null || missing.length > 0 || (props.mode === 'listing' && edit === null)"
        :aria-describedby="missing.length > 0 ? 'catalogue-share-missing' : undefined"
        @click="void send()"
      />
    </template>
  </SettingsDialog>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";

import { CATEGORY_WORDS, FILTER_WORDS, KIND_WORDS, LINK_WORDS, LISTING_WORDS, pictureAt, previewText } from "~/domain/app-catalogue";
import { LINK_KEYS, PICTURE_ACCEPT, badLinks, chosenBytes, formSaid, listingEdit, listingForm, mayShareAnew, openedScopes, ownPlugin, shareTargets } from "~/domain/catalogue-listing";

import { personaText, unfilledPlaceholders } from "~/domain/catalogue-persona";
import { formPictureSource, readPicture } from "~/domain/catalogue-picture-file";

import { CATALOGUE_CATEGORIES, SHARE_SCOPES, copiedItems, pluginName } from "#shared/app-catalogue";

import type { ListingForm } from "~/domain/catalogue-listing";
import type { Catalogue, CatalogueApp, CataloguePartRef, CatalogueSource, ShareScope } from "#shared/app-catalogue";
import type { PersonalApps } from "#shared/personal-apps";
import type { PersonalSkills } from "#shared/personal-skills";
import type { PersonalPersonas, PersonalVoices, VoiceState } from "#shared/personal-voices";

interface Props {
  mode?: "share" | "listing";
  // The plugin a new version or a listing edit is of; none for a new plugin.
  appId?: string | null;
  // The item the share was asked from, picked as it opens.
  preselect?: CataloguePartRef | null;
  // The company whose marketplace the reader is in, which an administrator names.
  company?: string | null;
}

interface Item {
  key: string;
  kind: CataloguePartRef["kind"];
  name: string;
  title: string;
  line: string;
  missing: boolean;
}

const props = withDefaults(defineProps<Props>(), { mode: "share", appId: null, preselect: null, company: null });
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ shared: [app: CatalogueApp] }>();
const { t, locale } = useI18n();

const catalogue = ref<Catalogue | null>(null);
const target = ref<CatalogueApp | null>(null);
const apps = ref<PersonalApps | null>(null);
const skills = ref<PersonalSkills | null>(null);
const personas = ref<PersonalPersonas | null>(null);
const voices = ref<PersonalVoices | null>(null);
// The words of a persona that stand instead of the supervisor's: the last version's, or those typed.
const written = ref<Record<string, string>>({});
// The titles the last version filed its personas under.
const titled = ref<Record<string, string>>({});
const readFailures = ref<string[]>([]);
const failure = ref("");
const reading = ref(false);
const busy = ref(false);
const refusal = ref("");
const iconRefusal = ref("");
const tab = ref("contents");
const name = ref("");
const picked = ref<string[]>([]);
const scopes = ref<ShareScope[]>([]);
const form = ref<ListingForm>(listingForm(null, locale.value));
// What the fields opened with, which what is sent and whether closing asks are read against.
const opened = ref<{ form: ListingForm; said: string } | null>(null);
const chooser = useTemplateRef<HTMLInputElement>("chooser");

const title = computed(() => {
  if (props.mode === "listing") return "app_catalogue.title.edit_listing";

  return target.value === null ? "app_catalogue.title.share" : "app_catalogue.title.share_version";
});
const tabs = computed(() => {
  const listing = { label: t("app_catalogue.label.tab_listing"), value: "listing" };

  return props.mode === "listing" ? [listing] : [{ label: t("app_catalogue.label.tab_contents"), value: "contents" }, listing, { label: t("app_catalogue.label.targets"), value: "targets" }];
});
// A plugin's texts are edited in the language they were written in, a new one's in the reader's.
const language = computed(() => target.value?.language ?? locale.value);

const keyOf = (kind: string, one: string) => `${kind}:${one}`;

const VOICE_STATE_WORDS: Readonly<Record<VoiceState, string>> = {
  fetching: "personal_voices.status.fetching",
  ready: "personal_voices.status.ready",
  failed: "personal_voices.status.failed"
};

const wornPersonas = computed(() => new Map((personas.value?.personas ?? []).map((one) => [one.supervisor, one])));
const personaOf = (part: string) => written.value[part] ?? wornPersonas.value.get(part)?.text ?? "";
const personaTitle = (part: string) => {
  const worn = wornPersonas.value.get(part);

  return titled.value[part] ?? worn?.label ?? worn?.supervisor ?? part;
};

// The reader's own items, and after them what was picked but is not among them, kept in view so it can be taken off.
const items = computed<Item[]>(() => {
  const copies = copiedItems(catalogue.value?.apps ?? [], catalogue.value?.me ?? "");
  const own: Item[] = [
    ...(apps.value?.items ?? []).filter((one) => !copies.has(one.name)).map((one) => ({
      key: keyOf(one.kind, one.name),
      kind: one.kind,
      name: one.name,
      title: one.entries[0]?.title ?? one.name,
      line: one.entries[0]?.description ?? "",
      missing: false
    })),
    ...(skills.value?.skills ?? [])
      .filter((one) => one.origin === "own")
      .map((one) => ({ key: keyOf("skill", one.name), kind: "skill" as const, name: one.name, title: one.titles[locale.value] ?? one.title ?? one.name, line: one.summaries[locale.value] ?? one.summary ?? one.description, missing: false })),
    ...[...wornPersonas.value].map(([part, one]) => ({ key: keyOf("persona", part), kind: "persona" as const, name: part, title: one.label ?? one.supervisor, line: "", missing: false })),
    ...(voices.value?.voices ?? [])
      .filter((one) => one.state === "ready" || picked.value.includes(keyOf("voice", one.name)))
      .map((one) => ({ key: keyOf("voice", one.name), kind: "voice" as const, name: one.name, title: previewText(one.title, locale.value), line: one.state === "ready" ? one.source : t(VOICE_STATE_WORDS[one.state]), missing: false }))
  ];
  const held = new Set(own.map((one) => one.key));
  const gone = picked.value
    .filter((key) => !held.has(key))
    .map((key) => {
      const [kind, ...rest] = key.split(":");
      const one = rest.join(":");

      // Nothing is said of an item whose list was not read; a persona carries its own words.
      if (kind === "persona") return { key, kind: "persona" as const, name: one, title: personaTitle(one), line: "", missing: false };

      const list = kind === "skill" ? skills.value : kind === "voice" ? voices.value : apps.value;

      return { key, kind: kind as Item["kind"], name: one, title: one, line: "", missing: list !== null };
    });

  return [...own, ...gone];
});
const itemChoices = computed(() => items.value.map((one) => ({ value: one.key, label: one.title, description: [t(KIND_WORDS[one.kind]), one.missing ? t("app_catalogue.label.item_gone") : one.line].filter(Boolean).join(" · ") })));
// An app and an MCP server are read off the reader's PC as they are shared.
const unreached = computed(() => apps.value?.reached === false && picked.value.some((key) => key.startsWith("app:") || key.startsWith("mcp:")));
const pickedPersonas = computed(() => items.value.filter((one) => one.kind === "persona" && picked.value.includes(one.key)));
// What keeps a persona's words from being sent, as the agency would refuse them.
const personaFaults = computed(() =>
  pickedPersonas.value.flatMap((one) => {
    const words = personaOf(one.name);

    if (words.trim() === "") return [t("app_catalogue.message.persona_empty", { name: one.title })];

    const left = unfilledPlaceholders(words);

    return left.length === 0 ? [] : [t("app_catalogue.message.persona_placeholders", { name: one.title, keys: left.map((key) => `{{${key}}}`).join(", ") })];
  })
);

const categoryItems = computed(() => [...CATALOGUE_CATEGORIES, "other" as const].map((value) => ({ value, label: t(CATEGORY_WORDS[value]) })));
const iconPreview = computed(() => ({ kind: "plugin" as const, extension: null, listing: { ...(target.value?.listing ?? EMPTY_LISTING), icon: { svg: form.value.svg === "" ? null : form.value.svg, name: form.value.iconName, picture: null } } }));
const EMPTY_LISTING = { category: null, details: {}, icon: null, pictures: [], links: { documentation: null, support: null, website: null, privacy: null }, developer: null };

const keptAt = computed(() => pictureAt(target.value?.id ?? null, props.company));

const broken = computed(() => badLinks(form.value));
const edit = computed(() => (opened.value === null ? null : listingEdit(opened.value.form, form.value, language.value)));
const scopeItems = computed(() => SHARE_SCOPES.map((scope) => ({ value: scope, label: t(FILTER_WORDS[scope]), disabled: catalogue.value?.ceiling.includes(scope) !== true })));
const targets = computed(() => shareTargets(scopes.value, catalogue.value?.ceiling ?? [], target.value?.targets ?? []));

const nameFault = computed(() => {
  if (target.value !== null || name.value === "") return undefined;
  if (!pluginName(name.value)) return t("app_catalogue.message.plugin_name_shape");

  return catalogue.value !== null && ownPlugin(catalogue.value, name.value) !== null ? t("app_catalogue.message.plugin_name_taken") : undefined;
});

// What the send still waits for, a line each.
const missing = computed<string[]>(() => {
  if (catalogue.value === null || busy.value) return [];

  const links = broken.value.length > 0 ? [t("app_catalogue.message.link_https")] : [];

  if (props.mode === "listing") return links;

  return [
    ...(picked.value.length === 0 ? [t("app_catalogue.message.missing_parts")] : []),
    ...personaFaults.value,
    ...(name.value === "" || nameFault.value !== undefined ? [t("app_catalogue.message.missing_name")] : []),
    ...links,
    ...(targets.value.length === 0 ? [t("app_catalogue.message.missing_targets")] : [])
  ];
});

const said = () => JSON.stringify([name.value, picked.value.toSorted(), pickedPersonas.value.map((one) => personaOf(one.name)), scopes.value.toSorted(), formSaid(form.value)]);
const dirty = computed(() => opened.value !== null && opened.value.said !== said());

const scope = () => (props.company === null ? {} : { company: props.company });

// One of the reader's own lists, its failure said beside the other's items rather than instead of them.
async function listed<T>(path: string, fallback: string): Promise<T | null> {
  try {
    return await $fetch<T>(path);
  } catch (error) {
    readFailures.value = [...readFailures.value, failureText(error, fallback)];

    return null;
  }
}

// The marketplace as the reader sees it, and their own items, then the fields filled from the plugin being shared anew.
async function read(): Promise<void> {
  reading.value = true;
  failure.value = "";
  readFailures.value = [];
  opened.value = null;
  refusal.value = "";
  iconRefusal.value = "";

  try {
    const read = await $fetch<Catalogue>("/api/account/app-catalogue", { query: scope() });

    if (props.mode === "share") {
      [apps.value, skills.value, personas.value, voices.value] = await Promise.all([
        listed<PersonalApps>("/api/account/personal-apps", t("personal_apps.error.read_failed")),
        listed<PersonalSkills>("/api/account/personal-skills", t("skills.error.read_failed")),
        listed<PersonalPersonas>("/api/account/personal-personas", t("app_catalogue.error.personas_unread")),
        listed<PersonalVoices>("/api/account/personal-voices", t("app_catalogue.error.voices_unread"))
      ]);
    }

    const found = foundOf(read);

    written.value = {};
    titled.value = {};
    if (props.mode === "share" && found !== null) await lastPersonas(found);
    fill(read, found);
  } catch (error) {
    catalogue.value = null;
    failure.value = failureText(error, t("app_catalogue.error.read_failed"));
  } finally {
    reading.value = false;
  }
}

// The plugin this dialog shares a new version of, or edits; none for a new one.
function foundOf(read: Catalogue): CatalogueApp | null {
  if (props.appId !== null) return read.apps.find((one) => one.id === props.appId) ?? null;

  const own = props.preselect === null ? null : ownPlugin(read, props.preselect.name);

  return own !== null && mayShareAnew(read, own) ? own : null;
}

// The words and titles the last version's personas were shared with, read from its source; one that was not read stays
// empty rather than taking the supervisor's words of now.
async function lastPersonas(found: CatalogueApp): Promise<void> {
  const parts = found.parts.filter((part) => part.kind === "persona");

  if (parts.length === 0) return;

  const source = await listed<CatalogueSource>(`/api/account/app-catalogue/${found.id}/source`, t("app_catalogue.error.source_failed"));

  for (const part of parts) {
    written.value[part.name] = (source === null ? null : personaText(source.files, part.path)) ?? "";
    const title = part.titles[found.language ?? locale.value] ?? Object.values(part.titles)[0];

    if (title !== undefined) titled.value[part.name] = title;
  }
}

function fill(read: Catalogue, found: CatalogueApp | null): void {
  const asked = props.preselect;
  const held = found?.parts.flatMap((part) => (part.kind === "app" || part.kind === "mcp" || part.kind === "skill" || part.kind === "persona" || part.kind === "voice" ? [keyOf(part.kind, part.name)] : [])) ?? [];

  catalogue.value = read;
  target.value = found;
  tab.value = props.mode === "listing" ? "listing" : "contents";
  name.value = found?.name ?? asked?.name ?? "";
  picked.value = [...new Set([...held, ...(asked === null ? [] : [keyOf(asked.kind, asked.name)])])];
  scopes.value = openedScopes(found, read.ceiling);
  form.value = listingForm(found, language.value);
  opened.value = { form: listingForm(found, language.value), said: said() };
}

watch(open, (now) => void (now ? read() : undefined), { immediate: true });

function removeIcon(): void {
  form.value.svg = "";
  form.value.iconName = null;
  form.value.iconPicture = null;
  iconRefusal.value = "";
}

async function chooseIcon(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];

  input.value = "";

  if (file === undefined) return;

  const held = form.value;
  const read = await readPicture(file, "icon", { count: 0, bytes: chosenBytes(held.pictures) });

  if ("fault" in read) {
    iconRefusal.value = t(read.fault);

    return;
  }

  iconRefusal.value = "";

  // An SVG icon travels as its text, a PNG or JPEG as its bytes.
  const svg = read.picture.type === "image/svg+xml" ? await file.text() : "";

  held.svg = svg;
  held.iconPicture = svg === "" ? read.picture : null;
}

function sharing(): Promise<CatalogueApp> {
  const parts = picked.value.map((key): CataloguePartRef => {
    const [kind, ...rest] = key.split(":");
    const one = rest.join(":");

    if (kind === "persona") return { kind, name: one, text: personaOf(one), title: personaTitle(one) };

    return { kind: kind as Exclude<CataloguePartRef["kind"], "persona">, name: one };
  });
  const listing = edit.value ?? undefined;

  return $fetch<CatalogueApp>("/api/account/app-catalogue", { method: "POST", body: { name: name.value, parts, targets: targets.value, listing, language: language.value } });
}

async function send(): Promise<void> {
  busy.value = true;
  refusal.value = "";

  try {
    const sent =
      props.mode === "share"
        ? await sharing()
        : await $fetch<CatalogueApp>(`/api/account/app-catalogue/${props.appId}/listing`, { method: "POST", query: scope(), body: edit.value ?? {} });

    opened.value = null;
    emit("shared", sent);
    open.value = false;
  } catch (error) {
    refusal.value = failureText(error, t(props.mode === "share" ? "app_catalogue.error.share_failed" : "app_catalogue.error.act_failed"));
  } finally {
    busy.value = false;
  }
}
</script>
