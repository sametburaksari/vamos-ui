// Drag & drop target resolution, layout-free: the canvas measures boxes (DOM) and hands them in;
// this module decides where a drop lands and whether the registry allows it there.

import type { BlockNode, BlockRegistry, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { findNode, type ContainerRef } from "../../../doc/ops";
import { checkPlacement, sameContainer } from "./blocks";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A block under the pointer, measured in canvas coordinates. */
export interface HitBox {
  id: string;
  rect: Rect;
  /** Flow of the list this block sits in: `y` stacks, `x` rows/columns. */
  axis: "x" | "y";
}

/** An empty slot placeholder under the pointer. */
export interface SlotHit {
  parentId: string;
  slot: string;
  rect: Rect;
}

export type DragPayload = { kind: "new"; node: BlockNode } | { kind: "move"; id: string };

export interface DropTarget {
  container: ContainerRef;
  /** Index for `insertNode` / `moveNode` (moveNode: position after the node was taken out). */
  index: number;
  /** Line (or box for empty slots) to draw. */
  indicator: Rect & { kind: "line-x" | "line-y" | "box" };
}

/** Bounding box of several rects (blocks rendered with `display: contents` have no own box). */
export function unionRect(rects: readonly Rect[]): Rect | null {
  const real = rects.filter((r) => r.width > 0 || r.height > 0);
  if (!real.length) return null;
  const x1 = Math.min(...real.map((r) => r.x));
  const y1 = Math.min(...real.map((r) => r.y));
  const x2 = Math.max(...real.map((r) => r.x + r.width));
  const y2 = Math.max(...real.map((r) => r.y + r.height));
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

const LINE = 2;

/**
 * Where a dragged block lands. `chain` is the hit block and its ancestors, innermost first.
 * Drops go before/after the innermost block that accepts the payload in its container;
 * a pointer over an empty slot drops into that slot.
 */
export function resolveDrop(doc: VamosDoc, registry: BlockRegistry, payload: DragPayload, point: { x: number; y: number }, chain: readonly HitBox[], emptySlot?: SlotHit | null): DropTarget | null {
  const what = payload.kind === "move" ? { id: payload.id } : { node: payload.node };
  const moving = payload.kind === "move" ? findNode(doc, payload.id) : null;

  if (emptySlot) {
    const container: ContainerRef = { parentId: emptySlot.parentId, slot: emptySlot.slot };
    if (checkPlacement(doc, registry, what, container, 0).ok) return { container, index: 0, indicator: { ...emptySlot.rect, kind: "box" } };
  }

  for (const box of chain) {
    const loc = findNode(doc, box.id);
    if (!loc) continue;
    // Never relative to the dragged node itself or anything inside it.
    if (moving && (box.id === moving.node.id || loc.ancestors.some((a) => a.id === moving.node.id))) continue;
    const r = box.rect;
    const before = box.axis === "y" ? point.y < r.y + r.height / 2 : point.x < r.x + r.width / 2;
    let index = loc.index + (before ? 0 : 1);
    if (moving && sameContainer(moving.container, loc.container) && moving.index < index) index -= 1;
    if (!checkPlacement(doc, registry, what, loc.container, index).ok) continue;
    if (moving && sameContainer(moving.container, loc.container) && moving.index === index) return null; // no-op
    const indicator =
      box.axis === "y"
        ? { x: r.x, y: (before ? r.y : r.y + r.height) - LINE / 2, width: r.width, height: LINE, kind: "line-y" as const }
        : { x: (before ? r.x : r.x + r.width) - LINE / 2, y: r.y, width: LINE, height: r.height, kind: "line-x" as const };
    return { container: loc.container, index, indicator };
  }
  return null;
}
