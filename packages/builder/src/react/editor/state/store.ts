// The editor store: the page doc with undo/redo (builder core `createHistory`) plus the UI state
// around it (selection, hover, device, zoom, panels, insert target, content locale). Framework-
// free; `subscribe` + `getState` plug into `useSyncExternalStore`. Every doc change goes through
// the builder core doc ops, so placement rules are the same as on the server.

import type { BlockNode, BlockRegistry, BlockSchedule, BlockTheme, SeoMeta, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { createHistory, type History } from "../../../doc/history";
import {
  DocOpError,
  duplicateNode,
  findNode,
  insertNode,
  mapNode,
  moveNode,
  patchProps,
  removeNode,
  setAnchor,
  setHidden,
  setLabel,
  setSchedule,
  setTheme,
  setVariant,
  unwrapNode,
  wrapNodes,
  type ContainerRef,
} from "../../../doc/ops";
import { applyTextEdit, type TextEdit } from "./text";
import { defaultInsertTarget, parentOf, selectionAfterRemove, stepSelection, type InsertTarget } from "./blocks";

export type Device = "desktop" | "tablet" | "mobile";
/** Canvas widths per device (desktop fills the available width). */
export const DEVICE_WIDTHS: Record<Device, number | null> = { desktop: null, tablet: 834, mobile: 390 };
export const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25] as const;

export type LeftTab = "widgets" | "navigator" | "library" | "page";
export type InspectorTab = "content" | "style" | "advanced";

export interface EditorError {
  code: string;
  message: string;
}

export interface EditorState {
  doc: VamosDoc;
  canUndo: boolean;
  canRedo: boolean;
  /** The doc differs from the last saved one. */
  dirty: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  device: Device;
  /** `"fit"` scales wide devices down to the available width. */
  zoom: number | "fit";
  leftTab: LeftTab;
  inspectorTab: InspectorTab;
  /** Set by a "+" in the canvas: the next widget click inserts here. */
  insertTarget: InsertTarget | null;
  /** Locale of the content being edited (canvas + localized fields). */
  contentLocale: string;
  /** Last rejected operation (placement rule, invalid value). */
  error: EditorError | null;
}

export interface EditorStoreOptions {
  doc: VamosDoc;
  registry: BlockRegistry;
  contentLocale: string;
  /** Id generator (tests). */
  newId?: () => string;
  /** History clock (tests). */
  now?: () => number;
}

export interface CommandResult {
  ok: boolean;
  error?: EditorError;
}

export type EditorStore = ReturnType<typeof createEditorStore>;

export function createEditorStore(opts: EditorStoreOptions) {
  const { registry } = opts;
  const history: History<VamosDoc> = createHistory(opts.doc, { now: opts.now });
  let saved: VamosDoc = opts.doc;
  let ui: Omit<EditorState, "doc" | "canUndo" | "canRedo" | "dirty"> = {
    selectedId: null,
    hoveredId: null,
    device: "desktop",
    zoom: "fit",
    leftTab: "widgets",
    inspectorTab: "content",
    insertTarget: null,
    contentLocale: opts.contentLocale,
    error: null,
  };
  const listeners = new Set<() => void>();
  let snapshot: EditorState | undefined;

  const emit = () => {
    snapshot = undefined;
    for (const l of [...listeners]) l();
  };
  history.subscribe(emit);

  const doc = () => history.present;
  const setUi = (patch: Partial<typeof ui>) => {
    let changed = false;
    for (const [k, v] of Object.entries(patch)) if (!Object.is((ui as Record<string, unknown>)[k], v)) changed = true;
    if (!changed) return;
    ui = { ...ui, ...patch };
    emit();
  };

  /** Keeps selection / hover pointing at nodes that still exist. */
  const reconcile = () => {
    const d = doc();
    const patch: Partial<typeof ui> = {};
    if (ui.selectedId && !findNode(d, ui.selectedId)) patch.selectedId = null;
    if (ui.hoveredId && !findNode(d, ui.hoveredId)) patch.hoveredId = null;
    const t = ui.insertTarget;
    if (t && "parentId" in t.container && !findNode(d, t.container.parentId)) patch.insertTarget = null;
    if (Object.keys(patch).length) setUi(patch);
  };

  const fail = (e: unknown): CommandResult => {
    if (e instanceof DocOpError) {
      const error = { code: e.code, message: e.message };
      setUi({ error });
      return { ok: false, error };
    }
    throw e;
  };

  /** Applies a doc transform as one undo step. */
  const apply = (fn: (d: VamosDoc) => VamosDoc, o: { coalesceKey?: string; select?: string | null } = {}): CommandResult => {
    let next: VamosDoc;
    try {
      next = fn(doc());
    } catch (e) {
      return fail(e);
    }
    if (ui.error) ui = { ...ui, error: null };
    history.push(next, o.coalesceKey ? { coalesceKey: o.coalesceKey } : undefined);
    if (o.select !== undefined) setUi({ selectedId: o.select });
    reconcile();
    return { ok: true };
  };

  const opts2 = { registry, newId: opts.newId };

  const store = {
    getState(): EditorState {
      if (snapshot) return snapshot;
      const h = history.getSnapshot();
      snapshot = { ...ui, doc: h.present, canUndo: h.canUndo, canRedo: h.canRedo, dirty: h.present !== saved };
      return snapshot;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get registry() {
      return registry;
    },

    // ---- UI
    select(id: string | null) {
      setUi({ selectedId: id && findNode(doc(), id) ? id : null, error: null });
    },
    hover(id: string | null) {
      setUi({ hoveredId: id });
    },
    setDevice(device: Device) {
      setUi({ device });
    },
    setZoom(zoom: number | "fit") {
      setUi({ zoom });
    },
    zoomStep(dir: -1 | 1, current: number) {
      const steps = ZOOM_STEPS as readonly number[];
      const i = dir > 0 ? steps.findIndex((s) => s > current + 0.001) : steps.findLastIndex((s) => s < current - 0.001);
      if (i >= 0) setUi({ zoom: steps[i]! });
    },
    setLeftTab(leftTab: LeftTab) {
      setUi({ leftTab });
    },
    setInspectorTab(inspectorTab: InspectorTab) {
      setUi({ inspectorTab });
    },
    setInsertTarget(insertTarget: InsertTarget | null) {
      setUi(insertTarget ? { insertTarget, leftTab: "widgets" } : { insertTarget });
    },
    setContentLocale(contentLocale: string) {
      setUi({ contentLocale });
    },
    clearError() {
      setUi({ error: null });
    },
    /** Reports a problem that did not come from a doc op (clipboard, network). */
    reportError(error: EditorError | null) {
      setUi({ error });
    },

    // ---- History
    undo() {
      history.undo();
      reconcile();
    },
    redo() {
      history.redo();
      reconcile();
    },
    /** Ends the current typing group (field blur). */
    seal() {
      history.seal();
    },
    /** Replaces the doc and clears history (load, revision restore, reload after a conflict). */
    reset(next: VamosDoc) {
      saved = next;
      history.reset(next);
      reconcile();
    },
    /** Records `d` as saved (dirty = present differs from it). */
    markSaved(d: VamosDoc) {
      if (saved === d) return;
      saved = d;
      emit();
    },
    get savedDoc() {
      return saved;
    },

    // ---- Doc commands
    /** Inserts nodes at a target (default: the canvas "+" target, else next to the selection). Selects the first. */
    insert(nodes: BlockNode | BlockNode[], target?: InsertTarget | null): CommandResult {
      const list = Array.isArray(nodes) ? nodes : [nodes];
      if (!list.length) return { ok: true };
      const t = target ?? ui.insertTarget ?? defaultInsertTarget(doc(), registry, ui.selectedId, list[0]!);
      const r = apply(
        (d) => {
          let out = d;
          list.forEach((n, i) => {
            out = insertNode(out, n, t.container, t.index === undefined ? undefined : t.index + i, opts2);
          });
          return out;
        },
        { select: list[0]!.id },
      );
      if (r.ok) setUi({ insertTarget: null });
      return r;
    },
    remove(id: string): CommandResult {
      const next = selectionAfterRemove(doc(), id);
      return apply((d) => removeNode(d, id, opts2), { select: ui.selectedId === id ? next : ui.selectedId });
    },
    duplicate(id: string): CommandResult {
      let copy = "";
      const r = apply((d) => {
        const out = duplicateNode(d, id, opts2);
        copy = out.id;
        return out.doc;
      });
      if (r.ok) setUi({ selectedId: copy });
      return r;
    },
    move(id: string, target: ContainerRef, index?: number): CommandResult {
      return apply((d) => moveNode(d, id, target, index, opts2), { select: id });
    },
    /** Moves a node one step up/down inside its container. */
    nudge(id: string, dir: -1 | 1): CommandResult {
      const loc = findNode(doc(), id);
      if (!loc) return { ok: false };
      const index = loc.index + dir;
      if (index < 0) return { ok: false };
      return apply((d) => moveNode(d, id, loc.container, index, opts2));
    },
    /** Replaces all props (inspector form). Typing in one block coalesces into one undo step. */
    setProps(id: string, props: Record<string, unknown>, coalesceKey = `${id}:props`): CommandResult {
      return apply((d) => mapNode(d, id, (n) => ({ ...n, props })), { coalesceKey });
    },
    patchProps(id: string, patch: Record<string, unknown>, coalesceKey?: string): CommandResult {
      return apply((d) => patchProps(d, id, patch), { coalesceKey });
    },
    /** Core text blocks: inline content + props (heading level). */
    setText(id: string, content: BlockNode["content"], coalesceKey = `${id}:content`): CommandResult {
      return apply((d) => mapNode(d, id, (n) => ({ ...n, content })), { coalesceKey });
    },
    /** Core text blocks edited with the rich-text editor: content, slots (list items, quote paragraphs) and props. */
    setTextBlock(id: string, edit: TextEdit, coalesceKey = `${id}:content`): CommandResult {
      return apply((d) => mapNode(d, id, (n) => applyTextEdit(n, edit)), { coalesceKey });
    },
    setVariant(id: string, variant: string | undefined): CommandResult {
      return apply((d) => setVariant(d, id, variant, opts2));
    },
    setTheme(id: string, theme: BlockTheme | undefined): CommandResult {
      return apply((d) => setTheme(d, id, theme, opts2), { coalesceKey: `${id}:theme` });
    },
    setAnchor(id: string, anchor: string | undefined): CommandResult {
      return apply((d) => setAnchor(d, id, anchor, opts2), { coalesceKey: `${id}:anchor` });
    },
    /** Navigator rename: the editor-only `label` of any block. */
    setLabel(id: string, label: string | undefined): CommandResult {
      return apply((d) => setLabel(d, id, label));
    },
    setHidden(id: string, hidden: boolean): CommandResult {
      return apply((d) => setHidden(d, id, hidden));
    },
    setSchedule(id: string, schedule: BlockSchedule | undefined): CommandResult {
      return apply((d) => setSchedule(d, id, schedule));
    },
    wrap(id: string, wrapperType = "container"): CommandResult {
      let wid = "";
      const r = apply((d) => {
        const out = wrapNodes(d, [id], { type: wrapperType }, opts2);
        wid = out.id;
        return out.doc;
      });
      if (r.ok) setUi({ selectedId: wid });
      return r;
    },
    unwrap(id: string): CommandResult {
      const loc = findNode(doc(), id);
      const first = loc ? Object.values(loc.node.slots ?? {}).flat()[0]?.id ?? null : null;
      return apply((d) => unwrapNode(d, id, opts2), { select: first ?? parentOf(doc(), id) });
    },
    /** Page-level SEO (`doc.seo`). */
    setSeo(seo: SeoMeta | undefined): CommandResult {
      return apply(
        (d) => {
          const next = { ...d };
          if (seo && Object.keys(seo).length) next.seo = seo;
          else delete next.seo;
          return next;
        },
        { coalesceKey: "doc:seo" },
      );
    },

    // ---- Keyboard navigation
    selectStep(dir: -1 | 1) {
      setUi({ selectedId: stepSelection(doc(), ui.selectedId, dir) });
    },
    selectParent() {
      if (!ui.selectedId) return;
      setUi({ selectedId: parentOf(doc(), ui.selectedId) });
    },
  };
  return store;
}
