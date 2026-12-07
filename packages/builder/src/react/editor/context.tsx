"use client";
// Editor context: the store, the save controller, the admin client and the page/site being
// edited, shared by the top bar, panels, canvas and inspector.

import * as React from "react";
import type { BlockNode, BlockRegistry } from "@vamos-ui/react/blocks/schema";
import type { MediaAdapter } from "@vamos-ui/react/media";
import type { AdminClient, SessionInfo } from "../../api/client";
import type { LibraryItem, SiteSettings } from "../../model/schemas";
import type { StoredPage } from "../../repo/pages";
import type { EditorT } from "./i18n";
import type { EditorState, EditorStore } from "./state/store";
import type { SaveController, SaveState } from "./state/save";
import type { EditorIssue } from "./state/issues";

/** What is being dragged right now (widgets panel → canvas, or a block inside the canvas). */
export type DragState = { kind: "new"; node: BlockNode } | { kind: "move"; id: string };

export interface EditorActions {
  save(): Promise<boolean>;
  publish(): Promise<void>;
  schedule(isoTime: string): Promise<void>;
  cancelSchedule(): Promise<void>;
  unpublish(): Promise<void>;
  openPreview(): Promise<void>;
  /** Inserts a new block of `type` (canvas "+" target, else next to the selection). */
  insertType(type: string): void;
  copy(cut?: boolean): Promise<void>;
  paste(text?: string | null): Promise<void>;
  /** Asks before leaving when there are unsaved changes. */
  exit(): void;
  openRevisions(): void;
  openIssues(): void;
  openSaveSection(id: string): void;
  openRename(id: string): void;
  insertLibrary(item: LibraryItem, mode: "copy" | "linked"): Promise<void>;
  unlinkSection(id: string): Promise<void>;
  updatePageMeta(patch: { title?: StoredPage["title"]; slugs?: Record<string, string> }): Promise<boolean>;
}

export interface EditorContextValue {
  store: EditorStore;
  save: SaveController;
  client: AdminClient;
  session: SessionInfo;
  registry: BlockRegistry;
  components?: Record<string, React.ComponentType<any>>;
  t: EditorT;
  uiLocale: string;
  site: (SiteSettings & { version: number }) | null;
  page: StoredPage;
  locales: string[];
  defaultLocale: string;
  can: { write: boolean; publish: boolean; library: boolean; media: boolean };
  media: MediaAdapter;
  drag: React.MutableRefObject<DragState | null>;
  actions: EditorActions;
  /** Issues from the last rejected publish (server side). */
  publishIssues: EditorIssue[];
  /** Library items by id (linked sections in the canvas). */
  library: { get(id: string): LibraryItem | null | undefined; load(id: string): void; version: number };
  /** Live announcement for screen readers. */
  announce(message: string): void;
}

const Ctx = React.createContext<EditorContextValue | null>(null);
export const EditorProvider = Ctx.Provider;

export function useEditor(): EditorContextValue {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("Editor components must be rendered inside <PageEditor>.");
  return v;
}

/** Subscribes to a slice of the editor state. */
export function useEditorState<T>(select: (s: EditorState) => T): T {
  const { store } = useEditor();
  return React.useSyncExternalStore(
    store.subscribe,
    () => select(store.getState()),
    () => select(store.getState()),
  );
}

export function useSaveState(): SaveState {
  const { save } = useEditor();
  return React.useSyncExternalStore(save.subscribe, save.getState, save.getState);
}
