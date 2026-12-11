<template>
  <!-- The machine section (docs/web.md, 「Settings」, the machine section): the reader's machines as a list, the
       machine their account is connected to first, as the account service answers it, read each time the section
       opens, and the nodes they stand on beside it, each line with the host and what the PC is as its last reading
       says. Each line carries what the reader may do with it: mark it the default node, give it another name where it
       is their own PC, and take it away, asked first as a step the line grows. Once agency's record names the bound
       machine, it is declared co-owned or no longer at once in agency, which judges that and the default in the
       reader's name. A person connects their machine through the desktop app, or adds a node to their account by one
       install line from Add node; connecting an account to another machine is the administrator's. -->
  <SettingsGroup data-machines>
    <FailedRead v-if="failure !== ''" class="py-3" :message="failure" :reading="reading" @retry="void read()" />
    <SettingsRow v-else-if="node !== null && items.length === 0" data-machines-none :label="$t('machines.label.none')" :description="$t('machines.message.none')">
      <UButton to="/desktop" color="neutral" variant="outline" icon="i-material-symbols-download" :label="$t('machines.action.desktop')" />
    </SettingsRow>
    <SkeletonStatus v-else-if="node === null" as="div" :label="$t('machines.status.loading')">
      <div v-for="one in 2" :key="one" class="flex flex-col gap-2 py-3">
        <SkeletonBar class="h-4 w-1/3" />
        <SkeletonBar class="h-3 w-2/3" />
      </div>
    </SkeletonStatus>
    <ul v-else ref="list" class="flex flex-col divide-y divide-default" :aria-label="$t('machines.label.machine_list')" data-machine-list>
      <li v-for="item in items" :key="item.key" class="flex flex-col" :data-machine-row="item.node ?? item.key" :data-machine-bound="item.bound ? '' : undefined">
        <div class="flex items-center gap-2 py-3">
          <form v-if="renaming === item.key" class="flex min-w-0 flex-1 items-center gap-2" data-machine-rename-form @submit.prevent="void rename(item)">
            <UInput v-model="renameDraft" :maxlength="NODE_NAME_MOST" class="min-w-0 flex-1" :aria-label="$t('machines.label.node_name')" autofocus data-machine-rename-input @keydown.esc.prevent="stopRenaming()" />
            <UButton type="submit" :label="$t('common.action.save')" :loading="changing === 'rename'" :disabled="changing !== null || !nodeNameFits(renameDraft)" data-machine-rename-save />
            <UButton color="neutral" variant="ghost" :label="$t('common.action.cancel')" :disabled="changing !== null" @click="stopRenaming()" />
          </form>
          <template v-else>
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                <span class="min-w-0 break-words text-sm text-highlighted" :title="item.node ?? undefined" data-machine-name>{{ item.name }}</span>
                <UBadge :color="item.state.color" variant="subtle" size="sm" :label="$t(item.state.label)" :data-machine-state="item.state.key" />
                <UBadge v-if="item.default" color="primary" variant="subtle" size="sm" :label="$t('machines.label.default_node')" data-machine-default-state />
                <UBadge v-if="item.coOwned" color="neutral" variant="subtle" size="sm" :label="$t('machines.label.co_owned')" data-machine-co-owned-state />
                <UBadge v-if="item.kind !== null" color="neutral" variant="subtle" size="sm" :label="$t(KIND_LABELS[item.kind])" data-machine-kind />
              </div>
              <p v-if="item.line !== ''" class="break-words text-sm text-muted" data-machine-facts>{{ item.line }}</p>
            </div>
            <IconButton
              v-if="item.node !== null && !item.default"
              icon="i-material-symbols-star-outline"
              :label="$t('organization.action.make_default')"
              :loading="changing === `default:${item.node}`"
              :disabled="changing !== null"
              data-machine-make-default
              @click="void markDefault(item.node)"
            />
            <IconButton
              v-if="item.node !== null && item.mine"
              icon="i-material-symbols-edit-outline"
              :label="$t('organization.action.rename')"
              :disabled="changing !== null"
              data-machine-rename
              @click="startRenaming(item)"
            />
            <IconButton
              v-if="asking !== item.key"
              icon="i-material-symbols-link-off"
              :label="item.mine || item.bound ? $t('machines.action.unbind_confirm') : $t('organization.action.undesignate')"
              :disabled="changing !== null || unbinding"
              :data-machine-key="item.key"
              data-machine-disconnect
              @click="void ask(item.key)"
            />
          </template>
        </div>
        <!-- The question names the machine and what becomes of it, the way out first and the way through last. -->
        <div v-if="asking === item.key" role="group" :aria-label="$t('machines.title.unbind', { name: item.name })" class="mb-3 flex flex-col gap-2 border-s-2 border-error ps-3 text-sm" data-machine-disconnect-ask>
          <i18n-t keypath="machines.title.unbind" tag="p" scope="global" class="break-keep break-words text-highlighted">
            <template #name>
              <span>{{ item.name }}</span>
            </template>
          </i18n-t>
          <p class="whitespace-pre-line break-keep break-words text-toned">{{ effectOf(item) }}</p>
          <p v-if="disconnectFailure !== ''" role="alert" class="text-error" data-machine-disconnect-failure>{{ disconnectFailure }}</p>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="$t('common.action.cancel')" :disabled="unbinding" data-machine-disconnect-cancel @click="cancel()" />
            <UButton color="error" :label="item.mine || item.bound ? $t('machines.action.unbind_confirm') : $t('organization.action.undesignate')" :loading="unbinding" data-machine-disconnect-confirm @click="void disconnect(item)" />
          </div>
        </div>
      </li>
    </ul>
    <template v-if="node !== null && failure === ''">
      <SettingsRow v-if="node.nodeSettled === true" :label="$t('machines.label.co_owned_switch')" :description="$t('organization.label.machine_co_owned_help')" data-machine-co-owned>
        <USwitch :model-value="node.coOwned === true" :loading="changing === 'coOwned'" :disabled="changing !== null" :aria-label="$t('machines.label.co_owned_switch')" @update:model-value="(on: boolean) => void coOwn(on)" />
      </SettingsRow>
      <p v-if="changeFailure !== ''" role="alert" class="pb-3 text-sm text-error" data-machine-change-failure>{{ changeFailure }}</p>
    </template>
    <SettingsRow v-if="node !== null && failure === ''" :label="$t('machines.action.add_node')" :description="$t('machines.message.add_node_row')" data-machine-add-node>
      <UButton color="neutral" variant="outline" icon="i-material-symbols-add" :label="$t('machines.action.add_node')" @click="adding = true" />
    </SettingsRow>
    <NodeInstallDialog v-model:open="adding" @settled="void read()" />
  </SettingsGroup>
</template>

<script setup lang="ts">
import { failureText } from "bmo-ui/app/domain/errors";
import { formatStamp, toUnixSeconds } from "bmo-ui/app/domain/time";

import { capacityText } from "~/domain/hardware";
import { countText } from "~/domain/numbers";
import { leaveEffectKey } from "~/domain/machine-unlink";
import { NODE_NAME_MOST, machineText, nodeNameFits, systemMachineName } from "#shared/person-machine";

import type { MachineFacts } from "#shared/hardware";
import type { PersonNodes } from "#shared/person-machine";
import type { MachineKind, UserNode } from "@web/server-client";

// The machine as the console's server answers it: the binding, with agency's records beside it where they could be
// read.
type Machine = UserNode & Partial<PersonNodes>;

// One line of the list: the machine the account is bound to, or a node its records name beside it.
interface MachineItem {
  key: string;
  // The node service's name of the node, none for a bound machine agency holds no record of yet.
  node: string | null;
  bound: boolean;
  name: string;
  mine: boolean;
  coOwned: boolean;
  default: boolean;
  state: { key: string; color: "success" | "warning" | "neutral"; label: string };
  // How the bound machine is connected, while the hub holds it.
  kind: MachineKind | null;
  // The host, the system, the processor and the memory its last reading names, with when it was bound on the bound line.
  line: string;
}

const { t } = useI18n();

const node = ref<Machine | null>(null);
// What each node's last reading says of its PC, by the node's name; none read yet reads as none.
const facts = ref<Record<string, MachineFacts>>({});
// How often the section reads the machine again while its node has not landed in agency.
const SETTLING_READ_MS = 5_000;
let settlingTimer: ReturnType<typeof setTimeout> | undefined;

// Waiting while the hub holds it not, being checked while the hub holds it and agency's record does not name it yet,
// and connected once it does or where agency could not be read (docs/web.md, 「Settings」, the machine section).
const state = computed(() => {
  if (node.value?.attached !== true) return { key: "waiting", color: "warning" as const, label: "machines.status.waiting" };
  if (node.value.nodeSettled === false) return { key: "settling", color: "neutral" as const, label: "machines.status.settling" };

  return { key: "attached", color: "success" as const, label: "machines.status.attached" };
});
const reading = ref(false);
const failure = ref("");
// The line whose question is open, and the line whose name is being changed with its draft.
const asking = ref<string | null>(null);
const renaming = ref<string | null>(null);
const renameDraft = ref("");
// The install dialog of Add node, open or not.
const adding = ref(false);
const unbinding = ref(false);
const disconnectFailure = ref("");
// The change of the co-owned mark, the default node, a name or a node taken away under way, and its refusal.
const changing = ref<"coOwned" | "rename" | `default:${string}` | null>(null);
const changeFailure = ref("");
const list = useTemplateRef<HTMLElement>("list");

// How the machine is connected, in the pack's words.
const KIND_LABELS: Readonly<Record<MachineKind, string>> = {
  desktop: "machines.label.desktop",
  installed: "machines.label.installed"
};

// The line under a name: the host, the system, the processor with its threads and the memory the last reading names, the host left out
// where it is the name already.
function factsLine(name: string, nodeName: string | null): string {
  const one = nodeName === null ? undefined : facts.value[nodeName];

  if (one === undefined) return "";

  const host = one.host !== null && one.host.trim().toLowerCase() !== name.trim().toLowerCase() ? one.host : null;

  const threads = one.threads === null ? null : t("hardware.label.threads", { n: countText(one.threads) });

  return [host, one.os, one.cpu, threads, one.memoryKb === null ? null : capacityText(one.memoryKb)].filter((part): part is string => part !== null && part !== "").join(" · ");
}

// The reader's machines as agency's records name them, the bound machine's first, each by its label where the node
// service lists one. A machine the system named, by its name or by a label that only repeats it, is My PC, the bound
// one first and the rest numbered after it.
const items = computed<MachineItem[]>(() => {
  const one = node.value;

  if (one === null) return [];

  const settled = one.nodeSettled === true && typeof one.node === "string";
  const listed: Omit<MachineItem, "name" | "line">[] = [];
  const raw: string[] = [];

  if (typeof one.agent === "string") {
    raw.push(one.label ?? one.agent);
    listed.push({
      key: "bound",
      node: settled ? one.node! : null,
      bound: true,
      mine: settled && one.mine === true,
      coOwned: one.coOwned === true,
      default: settled && one.default === true,
      state: state.value,
      kind: one.attached && one.kind != null ? one.kind : null
    });
  }

  for (const designation of one.designations ?? []) {
    raw.push(designation.label ?? designation.node);
    listed.push({
      key: `node:${designation.node}`,
      node: designation.node,
      bound: false,
      mine: designation.mine,
      coOwned: designation.coOwned,
      default: designation.default,
      state: designation.attached ? { key: "attached", color: "success", label: "machines.status.attached" } : { key: "waiting", color: "warning", label: "machines.status.waiting" },
      kind: null
    });
  }

  let counted = 0;

  return listed.map((item, index) => {
    const name = systemMachineName(raw[index]!) ? machineText(t, raw[index]!, ++counted) : raw[index]!;
    const line = factsLine(name, item.node);
    const bound = item.bound && one.boundAt != null ? `${t("machines.label.bound_at")} ${formatStamp(toUnixSeconds(one.boundAt))}` : "";

    return { ...item, name, line: [line, bound].filter((part) => part !== "").join(" · ") };
  });
});

// What taking a line away does: for the bound machine, its BMO and agents leave it and, where it is sent a leave, how
// its program ends; for a PC of the reader's own, the PC is told to leave too; for any other node, only the account's
// place on it goes.
function effectOf(item: MachineItem): string {
  if (!item.bound) return t(item.mine && !item.coOwned ? "machines.message.disconnect_own" : "machines.message.disconnect_other");

  const leave = leaveEffectKey(node.value);

  return [t("machines.message.unbind"), ...(leave === null ? [] : [t(leave)])].join("\n");
}

// One change made at once and the machine read again from what it answers; a refusal said under the list.
async function change(what: NonNullable<typeof changing.value>, work: () => Promise<Machine>, fallback = "machines.error.failed"): Promise<boolean> {
  changing.value = what;
  changeFailure.value = "";
  try {
    node.value = await work();

    return true;
  } catch (error) {
    changeFailure.value = failureText(error, t(fallback));

    return false;
  } finally {
    changing.value = null;
  }
}

function coOwn(on: boolean): void {
  void change("coOwned", () => $fetch<Machine>("/api/me/machine/co-owned", { method: "PUT", body: { coOwned: on } }));
}

function markDefault(name: string): void {
  void change(`default:${name}`, () => $fetch<Machine>(`/api/me/machine/nodes/${encodeURIComponent(name)}/default`, { method: "PUT" }));
}

function startRenaming(item: MachineItem): void {
  changeFailure.value = "";
  renameDraft.value = item.name;
  renaming.value = item.key;
}

function stopRenaming(): void {
  renaming.value = null;
}

// A name given at once; the line is read again from what the server answers, a refusal said under the list.
async function rename(item: MachineItem): Promise<void> {
  if (item.node === null || !nodeNameFits(renameDraft.value)) return;

  const label = renameDraft.value.trim();
  const node = item.node;

  if (await change("rename", () => $fetch<Machine>(`/api/me/machine/nodes/${encodeURIComponent(node)}/label`, { method: "PUT", body: { label } }), "machines.error.rename_failed")) renaming.value = null;
}

async function read(): Promise<void> {
  reading.value = true;
  try {
    node.value = await $fetch<Machine>("/api/me/machine");
    failure.value = "";
    clearTimeout(settlingTimer);
    if (state.value.key === "settling") settlingTimer = setTimeout(() => void read(), SETTLING_READ_MS);
    void readFacts();
  } catch (error) {
    failure.value = failureText(error, t("machines.error.failed"));
  } finally {
    reading.value = false;
  }
}

// What the readings say of the reader's machines, read apart so the list stands without them; where they cannot be
// read, the lines stand with their names alone.
async function readFacts(): Promise<void> {
  facts.value = await $fetch<Record<string, MachineFacts>>("/api/me/machine/facts").catch(() => ({}));
}

// The question opened under the line, the keyboard's place handed to its way out; closed, it goes back to the line.
async function ask(key: string): Promise<void> {
  disconnectFailure.value = "";
  asking.value = key;
  await nextTick();
  list.value?.querySelector<HTMLElement>("[data-machine-disconnect-cancel]")?.focus();
}

async function cancel(): Promise<void> {
  const key = asking.value;

  asking.value = null;
  await nextTick();
  if (key !== null) list.value?.querySelector<HTMLElement>(`[data-machine-key="${CSS.escape(key)}"]`)?.focus();
}

// The line taken away once the reader goes through, and the section read again; a refusal stands in the question. The
// bound machine goes by the route that unbinds it, any other node by its own.
async function disconnect(item: MachineItem): Promise<void> {
  unbinding.value = true;
  disconnectFailure.value = "";
  try {
    if (item.bound) {
      await $fetch("/api/me/machine", { method: "DELETE" });
    } else if (item.node !== null) {
      node.value = await $fetch<Machine>(`/api/me/machine/nodes/${encodeURIComponent(item.node)}`, { method: "DELETE" });
    }
    asking.value = null;
  } catch (error) {
    disconnectFailure.value = failureText(error, t(item.bound ? "machines.error.unbind_failed" : "machines.error.disconnect_failed"));
  } finally {
    unbinding.value = false;
  }
  if (disconnectFailure.value === "") await read();
}

onMounted(() => void read());
onBeforeUnmount(() => clearTimeout(settlingTimer));
</script>
