"use client";
// Keyboard shortcuts + clipboard events, attached to the admin document (editor root) and to the
// canvas iframe document. The key → command mapping is pure (state/shortcuts.ts).

import * as React from "react";
import { useEditor } from "./context";
import { commandForKey, isMacPlatform, isTypingTarget, type EditorCommand } from "./state/shortcuts";
import { CLIPBOARD_MIME, serializeBlocks, CLIPBOARD_STORAGE_KEY } from "./state/clipboard";
import { findNode } from "../../doc/ops";

/** Widgets that own their arrow keys (trees, menus, lists, tabs, sliders). */
const OWNS_ARROWS = '[role="tree"],[role="menu"],[role="listbox"],[role="tablist"],[role="slider"],[role="radiogroup"],[role="grid"],[role="dialog"],[role="toolbar"]';

/** Runs an editor command; returns false when it did not apply (so the key keeps its default). */
export function useRunCommand() {
  const { store, actions, can } = useEditor();
  return React.useCallback(
    (cmd: EditorCommand): boolean => {
      const s = store.getState();
      const sel = s.selectedId;
      switch (cmd) {
        case "save":
          void actions.save();
          return true;
        case "undo":
          if (!s.canUndo || !can.write) return false;
          store.undo();
          return true;
        case "redo":
          if (!s.canRedo || !can.write) return false;
          store.redo();
          return true;
        case "delete":
          if (!sel || !can.write) return false;
          store.remove(sel);
          return true;
        case "duplicate":
          if (!sel || !can.write) return false;
          store.duplicate(sel);
          return true;
        case "moveUp":
        case "moveDown":
          if (!sel || !can.write) return false;
          store.nudge(sel, cmd === "moveUp" ? -1 : 1);
          return true;
        case "selectNext":
          store.selectStep(1);
          return true;
        case "selectPrev":
          store.selectStep(-1);
          return true;
        case "selectParent":
          if (s.insertTarget) store.setInsertTarget(null);
          else store.selectParent();
          return true;
        case "deselect":
          if (s.insertTarget) store.setInsertTarget(null);
          else store.select(null);
          return true;
        case "zoomIn":
        case "zoomOut":
          store.zoomStep(cmd === "zoomIn" ? 1 : -1, typeof s.zoom === "number" ? s.zoom : 1);
          return true;
        case "zoomReset":
          store.setZoom(s.zoom === "fit" ? 1 : "fit");
          return true;
        default:
          // copy / cut / paste go through the native clipboard events below
          return false;
      }
    },
    [store, actions, can],
  );
}

/**
 * Listens on `target` (a document or the editor root element). `canvas`: the iframe document,
 * where arrows always navigate blocks.
 */
export function useEditorKeys(target: Document | HTMLElement | null, o: { canvas?: boolean } = {}) {
  const { store, actions, can, t, announce } = useEditor();
  const run = useRunCommand();
  const mac = React.useMemo(() => isMacPlatform(), []);

  React.useEffect(() => {
    if (!target) return;
    const onKey = (ev: Event) => {
      const e = ev as KeyboardEvent;
      if (e.defaultPrevented || e.isComposing) return;
      const el = e.target as Element | null;
      const typing = isTypingTarget(el);
      const cmd = commandForKey(e, { mac, typing, hasSelection: !!store.getState().selectedId });
      if (!cmd || cmd === "copy" || cmd === "cut" || cmd === "paste") return;
      if (!o.canvas) {
        const arrows = cmd === "selectNext" || cmd === "selectPrev" || cmd === "selectParent" || cmd === "deselect";
        const canClose = typeof el?.closest === "function";
        const inScope = !el || el === el.ownerDocument?.body || (canClose && !!el.closest("[data-vbe-keys]"));
        if ((arrows || cmd === "delete") && !inScope) return;
        if (arrows && canClose && el!.closest(OWNS_ARROWS)) return;
      }
      if (run(cmd)) e.preventDefault();
    };
    const owner = (target as Node).ownerDocument ?? (target as Document);
    const selectionText = () => (owner.getSelection?.()?.toString() ?? "").length > 0;
    const onCopy = (ev: Event) => {
      const e = ev as ClipboardEvent;
      const id = store.getState().selectedId;
      if (!id || isTypingTarget(e.target) || selectionText()) return;
      const node = findNode(store.getState().doc, id)?.node;
      if (!node) return;
      const text = serializeBlocks([node]);
      e.clipboardData?.setData("text/plain", text);
      try {
        e.clipboardData?.setData(CLIPBOARD_MIME, text);
      } catch {
        /* custom types unsupported */
      }
      try {
        localStorage.setItem(CLIPBOARD_STORAGE_KEY, text);
      } catch {
        /* storage off */
      }
      e.preventDefault();
      if (e.type === "cut" && can.write) store.remove(id);
      announce(t("copied", { count: 1 }));
    };
    const onPaste = (ev: Event) => {
      const e = ev as ClipboardEvent;
      if (isTypingTarget(e.target) || !can.write) return;
      const text = e.clipboardData?.getData(CLIPBOARD_MIME) || e.clipboardData?.getData("text/plain");
      if (!text || !text.includes('"$vamos"')) return;
      e.preventDefault();
      void actions.paste(text);
    };
    target.addEventListener("keydown", onKey);
    target.addEventListener("copy", onCopy);
    target.addEventListener("cut", onCopy);
    target.addEventListener("paste", onPaste);
    return () => {
      target.removeEventListener("keydown", onKey);
      target.removeEventListener("copy", onCopy);
      target.removeEventListener("cut", onCopy);
      target.removeEventListener("paste", onPaste);
    };
  }, [target, mac, store, run, o.canvas, actions, can.write, t, announce]);
}
