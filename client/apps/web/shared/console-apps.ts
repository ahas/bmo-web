// The console apps the administrator switches off for the whole deployment, and what goes with each
// (docs/web.md, 「Screens a unit brings」).

/** Words by console language; empty where nothing names them, and the service's name stands for them then. */
export type ConsoleAppWords = Record<string, string>;

export interface ConsoleApp {
  service: string;
  names: ConsoleAppWords;
  icon: string;
  on: boolean;
  /** The other apps switched on whose screens call this one. */
  callers: { service: string; names: ConsoleAppWords }[];
  /** The titles of the panels this app draws on other screens. */
  panels: ConsoleAppWords[];
  /** Whether the console translates through this app's service. */
  translator: boolean;
  /** Whether the app has share links, which close with it. */
  shares: boolean;
}

export interface ConsoleApps {
  apps: ConsoleApp[];
}
