import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

import { addVitePlugin, defineNuxtModule } from "nuxt/kit";

import { ownPackages, packageFolder, writeNotice } from "../licenses/notice";
import { consoleVersionAt } from "./console-version";

// The licence notices a production build ships (docs/web.md, 「Running as a service」): one for what the browser
// loads and one for the server's code and packages, each written from what the bundlers took. A package or a font
// the policy does not allow stops the build (docs/checks.md, 「The console's production build」).

const FONT = /\.(woff2?|ttf|otf|eot)$/i;
const ICONS = "@iconify-json/";

type Written = Extract<ReturnType<typeof writeNotice>, { text: string }>;
type Bundle = Record<string, { type: string; fileName: string; modules?: object; originalFileNames?: string[] }>;

interface Manifest {
  name: string;
  version: string;
  repository?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

function manifestOf(folder: string): Manifest {
  return JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as Manifest;
}

function collect(bundle: Bundle, into: Set<string>): void {
  for (const output of Object.values(bundle)) {
    for (const id of Object.keys(output.modules ?? {})) {
      const folder = packageFolder(id);

      if (folder) into.add(folder);
    }
  }
}

// The folder a package is installed at, found from a folder that depends on it.
function installed(from: string, name: string): string {
  for (let at = realpathSync(from); at !== dirname(at); at = dirname(at)) {
    const folder = join(at, "node_modules", name);

    if (existsSync(join(folder, "package.json"))) return realpathSync(folder);
  }

  throw new Error(`${name}, which ${from} names, is not installed`);
}

// The icon sets the manifests name: the server hands their icons to the browser, so no chunk of the build holds them.
function iconSets(projects: string[]): string[] {
  return projects.flatMap((project) => {
    const { dependencies, devDependencies } = manifestOf(project);

    return Object.keys({ ...dependencies, ...devDependencies })
      .filter((name) => name.startsWith(ICONS))
      .map((name) => installed(project, name));
  });
}

// The packages Nitro traced into the server's output: by their names, and under `.nitro` by name and version
// where more than one version ships.
function traced(folder: string): string[] {
  if (!existsSync(folder)) return [];

  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);

    if (name === ".nitro" || name.startsWith("@")) return traced(path);

    return existsSync(join(path, "package.json")) ? [path] : [];
  });
}

// The installed package a traced copy was taken from. The copy has lost its licence files.
function installedCopy(store: string, { name, version }: Manifest): string | null {
  const prefix = `${name.replace("/", "+")}@${version}`;
  const entry = readdirSync(store).find((one) => one === prefix || one.startsWith(`${prefix}+`));

  return entry === undefined ? null : join(store, entry, "node_modules", name);
}

// The notice, and beside it the whole source of each library whose terms ask for it.
function write(folder: string, { text, sources }: Written): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "licenses.txt"), text);

  for (const source of sources) {
    cpSync(source.folder, join(folder, "license-sources", `${source.name}-${source.version}`), {
      recursive: true,
      filter: (from) => basename(from) !== "node_modules"
    });
  }
}

export default defineNuxtModule({
  meta: { name: "bmo-third-party-licenses" },
  setup(_options, nuxt) {
    if (nuxt.options.dev) return;

    const app = nuxt.options.rootDir;
    const client = resolve(app, "../..");
    const ui = (nuxt.options._layers ?? []).map((layer) => layer.config.rootDir).find((root) => manifestOf(root).name === "bmo-ui");

    if (ui === undefined) throw new Error("The bmo-ui layer is not among the console's layers.");

    const browser = new Set<string>();
    const server = new Set<string>();
    const fonts = new Set<string>();
    const unnamedFonts: string[] = [];
    let own: Set<string>;
    let browserNotice: Written | undefined;

    const noticeOf = (folders: Iterable<string>, emitted: string[] = [], refused: string[] = []): Written => {
      own ??= ownPackages([client, app]);

      const answer = writeNotice({
        folders: [...folders],
        fonts: emitted,
        own,
        source: { repository: manifestOf(app).repository!, commit: consoleVersionAt(app) }
      });
      const refusals = [...refused, ...("refusals" in answer ? answer.refusals : [])];

      if (refusals.length > 0 || "refusals" in answer) throw new Error(`the licence notice refuses:\n${refusals.join("\n")}`);

      return answer;
    };

    addVitePlugin({
      name: "bmo-third-party-licenses",
      apply: "build",
      generateBundle: {
        order: "post",
        handler(_output, bundle) {
          if (this.environment.name !== "client") return collect(bundle as Bundle, server);

          collect(bundle as Bundle, browser);

          for (const asset of Object.values(bundle as Bundle)) {
            if (asset.type !== "asset" || !FONT.test(asset.fileName)) continue;
            if (!asset.originalFileNames?.length) unnamedFonts.push(`${asset.fileName}: the build names no file it came from`);

            for (const file of asset.originalFileNames ?? []) fonts.add(resolve(this.environment.config.root, file));
          }

          for (const folder of iconSets([app, ui])) browser.add(folder);

          // Refused here, early in the build, and written once Nitro has emptied its output folder.
          browserNotice = noticeOf(browser, [...fonts], unnamedFonts);
        }
      }
    });

    // Web workers are bundled apart, by plugins of their own.
    const workerPlugins = nuxt.options.vite.worker?.plugins;

    nuxt.options.vite.worker = {
      ...nuxt.options.vite.worker,
      plugins: () => [
        ...(workerPlugins?.() ?? []),
        { name: "bmo-third-party-licenses-worker", generateBundle: (_output: unknown, bundle: unknown) => collect(bundle as Bundle, browser) }
      ]
    };

    nuxt.hook("nitro:init", (nitro) => {
      nitro.hooks.hook("rollup:before", (_nitro, config) => {
        (config.plugins as unknown[]).push({
          name: "bmo-third-party-licenses-server",
          generateBundle: (_output: unknown, bundle: Bundle) => collect(bundle, server)
        });
      });

      nitro.hooks.hook("compiled", () => {
        const store = join(client, "node_modules", ".bun");
        const missing: string[] = [];

        for (const folder of traced(join(nitro.options.output.serverDir, "node_modules"))) {
          const manifest = manifestOf(folder);
          // The console's own packages are installed from a file or the workspace, under no version of their own.
          const mine = ownPackages([client, app]).has(manifest.name);
          const copy = mine ? installed(app, manifest.name) : installedCopy(store, manifest);

          if (copy !== null) server.add(copy);
          else missing.push(`${manifest.name}@${manifest.version}: no installed copy to read its licence from`);
        }

        write(nitro.options.output.serverDir, noticeOf(server, [], missing));
      });
    });

    nuxt.hook("nitro:build:public-assets", (nitro) => {
      if (browserNotice === undefined) throw new Error("the client build left no licence notice to write");

      write(nitro.options.output.publicDir, browserNotice);
    });
  }
});
