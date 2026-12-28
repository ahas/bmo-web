import type { FolderColour } from "#shared/sidebar-layout";

// What the folder dialog is opened on.
export interface AskedFolder {
  title: string;
  // Whether the folder stands already, else the dialog makes one.
  stands: boolean;
  name: string | null;
  colour: FolderColour | null;
  // The word a folder left without a name is called by; a folder with none must be named.
  fallback?: string;
  save: (name: string | null, colour: FolderColour | null) => void;
}

/** A new folder's id: unlike any other of the reader's, on a page served without a secure context too. */
export function newFolderId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
