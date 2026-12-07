// Keyboard shortcuts of the editor, as a pure key → command mapping (tested without a DOM).

export type EditorCommand =
  | "undo"
  | "redo"
  | "save"
  | "delete"
  | "duplicate"
  | "selectPrev"
  | "selectNext"
  | "selectParent"
  | "moveUp"
  | "moveDown"
  | "deselect"
  | "copy"
  | "cut"
  | "paste"
  | "zoomIn"
  | "zoomOut"
  | "zoomReset";

export interface KeyLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

export interface ShortcutContext {
  /** Apple platforms use ⌘, others Ctrl. */
  mac: boolean;
  /** Focus is in a text field / contenteditable: only global shortcuts apply. */
  typing: boolean;
  hasSelection: boolean;
}

/**
 * The command for a key press, or null. While typing only save/undo-free globals pass through
 * (the field handles its own undo). Copy/cut/paste are listed for menus; the canvas handles the
 * real clipboard events.
 */
export function commandForKey(e: KeyLike, ctx: ShortcutContext): EditorCommand | null {
  const mod = ctx.mac ? !!e.metaKey && !e.ctrlKey : !!e.ctrlKey && !e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && !e.altKey && key === "s") return "save";
  if (ctx.typing) return null;
  if (mod && !e.altKey) {
    if (key === "z") return e.shiftKey ? "redo" : "undo";
    if (key === "y" && !ctx.mac) return "redo";
    if (key === "d" && ctx.hasSelection) return "duplicate";
    if (key === "c" && ctx.hasSelection) return "copy";
    if (key === "x" && ctx.hasSelection) return "cut";
    if (key === "v") return "paste";
    if (key === "=" || key === "+") return "zoomIn";
    if (key === "-") return "zoomOut";
    if (key === "0") return "zoomReset";
    if (key === "ArrowUp" && ctx.hasSelection) return "moveUp";
    if (key === "ArrowDown" && ctx.hasSelection) return "moveDown";
    return null;
  }
  if (e.metaKey || e.ctrlKey) return null;
  if ((key === "Delete" || key === "Backspace") && ctx.hasSelection) return "delete";
  if (key === "Escape") return ctx.hasSelection ? "selectParent" : "deselect";
  if (e.altKey) {
    if (key === "ArrowUp" && ctx.hasSelection) return "moveUp";
    if (key === "ArrowDown" && ctx.hasSelection) return "moveDown";
    return null;
  }
  if (key === "ArrowUp") return "selectPrev";
  if (key === "ArrowDown") return "selectNext";
  return null;
}

/** Whether a DOM target is a text-entry control (shortcuts must not steal its keys). */
export function isTypingTarget(target: unknown): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean; type?: string; closest?: (s: string) => unknown } | null;
  if (!el || typeof el.tagName !== "string") return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag === "input") return !["checkbox", "radio", "button", "submit", "range", "color", "file", "reset"].includes((el.type ?? "text").toLowerCase());
  return false;
}

export const isMacPlatform = (nav: { platform?: string; userAgent?: string } | undefined = typeof navigator !== "undefined" ? navigator : undefined): boolean =>
  !!nav && /mac|iphone|ipad|ipod/i.test(nav.platform || nav.userAgent || "");
