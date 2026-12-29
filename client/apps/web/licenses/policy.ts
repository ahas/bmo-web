// Which licences the console may ship, and what a package or a font leaves out of its own folder.

/** Licences a notice alone meets. */
export const NOTICE_ONLY: ReadonlySet<string> = new Set([
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "0BSD",
  "Unlicense",
  "CC0-1.0",
  "BlueOak-1.0.0",
  "Unicode-3.0",
  "Zlib"
]);

/** Exceptions that only add a permission to their licence, which is then judged and given alone. */
export const PERMITTING_EXCEPTIONS: ReadonlySet<string> = new Set(["LLVM-exception"]);

/** Licences that ask for the source's address beside the notice. */
export const WITH_SOURCE: ReadonlySet<string> = new Set(["MPL-2.0", "EPL-2.0"]);

export const LGPL = "LGPL-3.0-or-later";

// `source`: built into the console, so its source ships with the notice. `shared-library`: a library file of its
// own that can be replaced.
export type LgplTerms = "source" | "shared-library";

/** The LGPL libraries allowed, each by name since its duties follow how it is built in. */
export const LGPL_PACKAGES: ReadonlyMap<string, LgplTerms> = new Map([
  ["codec-parser", "source"],
  ["@img/sharp-libvips-linux-x64", "shared-library"],
  ["@img/sharp-libvips-linuxmusl-x64", "shared-library"]
]);

export interface LicenceText {
  title: string;
  file: URL;
}

export interface Supplement {
  /** The licence of a package whose manifest names none. */
  licence?: string;
  /** Stands for the licence file a package does not ship. */
  licenceText?: LicenceText;
  /** Other work compiled or packed into the package, listed beside its own licence. */
  compiledIn?: LicenceText[];
  /** The one version this was read from: any other is refused until its contents are read again. */
  version?: string;
}

export function textFile(name: string): URL {
  return new URL(`./texts/${name}`, import.meta.url);
}

const text = (title: string, name: string): LicenceText => ({ title, file: textFile(name) });

const onnxruntime = text("ONNX Runtime licence", "onnxruntime.txt");
const libopus: Supplement = { compiledIn: [text("libopus, compiled into its WebAssembly", "libopus.txt")] };

export const SUPPLEMENTS: ReadonlyMap<string, Supplement> = new Map<string, Supplement>([
  ["vaul-vue", { licence: "MIT", licenceText: text("vaul-vue licence", "vaul-vue.txt") }],
  ["khroma", { licence: "MIT" }],
  [
    "@ricky0123/vad-web",
    {
      licenceText: text("vad-web licence", "vad-web.txt"),
      compiledIn: [text("Silero VAD model", "silero-vad.txt")]
    }
  ],
  ["@iconify-json/material-symbols", { licenceText: text("Material Symbols licence", "Apache-2.0.txt") }],
  ["@iconify-json/simple-icons", { licenceText: text("Simple Icons licence", "CC0-1.0.txt") }],
  ["@iconify-json/material-icon-theme", { licenceText: text("Material Icon Theme licence", "material-icon-theme.txt") }],
  [
    "onnxruntime-web",
    {
      version: "1.31.1",
      licenceText: onnxruntime,
      compiledIn: [
        {
          title: "ONNX Runtime third-party notices",
          file: new URL("../../../vendor/onnxruntime-ThirdPartyNotices-1.31.1.txt.gz", import.meta.url)
        }
      ]
    }
  ],
  ["onnxruntime-common", { licenceText: onnxruntime }],
  [
    "@wasm-audio-decoders/common",
    { version: "9.0.7", compiledIn: [text("puff, compiled into its WebAssembly", "puff.txt")] }
  ],
  ["opus-decoder", { ...libopus, version: "0.7.12" }],
  ["@wasm-audio-decoders/opus-ml", { ...libopus, version: "0.0.3" }]
]);

export interface FontSupplement {
  /** The package that ships the font files, and how their names begin. */
  package: string;
  prefix: string;
  name: string;
  licence: string;
  texts: LicenceText[];
}

export const FONT_SUPPLEMENTS: readonly FontSupplement[] = [
  {
    package: "bmo-ui",
    prefix: "Pretendard",
    name: "Pretendard",
    licence: "OFL-1.1",
    texts: [text("Pretendard licence", "pretendard.txt")]
  },
  {
    package: "bmo-ui",
    prefix: "CaskaydiaCove",
    name: "CaskaydiaCove Nerd Font",
    licence: "OFL-1.1",
    texts: [text("Cascadia Code licence", "cascadia-code.txt"), text("Nerd Fonts notice", "nerd-fonts.txt")]
  }
];
