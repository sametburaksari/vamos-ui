// Block-level helpers for the editor: titles, placement checks, default insert targets, new
// nodes for the inserter, selection navigation. Pure (no DOM, no React).

import { isCoreTextType } from "@vamos-ui/react/blocks/schema";
import type { AnyBlockDefinition, BlockNode, BlockRegistry, VamosDoc } from "@vamos-ui/react/blocks/schema";
import {
  DocOpError,
  GLOBAL_SECTION_TYPE,
  createNode,
  findNode,
  getContainer,
  insertNode,
  moveNode,
  registryWithGlobals,
  walkDoc,
  type ContainerRef,
  type DocRegion,
} from "../../../doc/ops";
import { newBlockId } from "../../../doc/ids";

export const sameContainer = (a: ContainerRef, b: ContainerRef): boolean =>
  "region" in a ? "region" in b && a.region === b.region : "parentId" in b && a.parentId === b.parentId && a.slot === b.slot;

export const containerKey = (c: ContainerRef): string => ("region" in c ? `region:${c.region}` : `slot:${c.parentId}:${c.slot}`);

const humanize = (s: string) => s.replace(/[-_]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Definition of a node type (registry + `global-section`). */
export function defOf(registry: BlockRegistry, type: string): AnyBlockDefinition | undefined {
  return registryWithGlobals(registry).get(type);
}

/** Names of a node's slots in declared order (definition first, then any extra stored ones). */
export function slotNames(registry: BlockRegistry, node: BlockNode): string[] {
  const def = defOf(registry, node.type);
  const declared = def && !isCoreTextType(node.type) ? Object.keys(def.slots ?? {}) : [];
  return [...new Set([...declared, ...Object.keys(node.slots ?? {})])];
}

/** The editor-facing name of a node: its `label` prop when the block has one, else the block title. */
export function nodeLabel(registry: BlockRegistry, node: BlockNode, typeTitle?: (type: string) => string | undefined): string {
  const own = node.props?.label;
  if (typeof own === "string" && own.trim()) return own.trim();
  return typeTitle?.(node.type) ?? defOf(registry, node.type)?.title ?? humanize(node.type);
}

/** Whether the block has a free-text `label` prop the navigator can rename. */
export function canRename(registry: BlockRegistry, node: BlockNode): boolean {
  const def = defOf(registry, node.type);
  const shape = (def?.schema as unknown as { shape?: Record<string, unknown> } | undefined)?.shape;
  return !!shape && "label" in shape;
}

export interface PlacementCheck {
  ok: boolean;
  /** Why not (DocOpError message). */
  reason?: string;
  code?: string;
}

/** Dry-runs an insert or move with the registry rules (regions, slot allow/min/max, cycles). */
export function checkPlacement(doc: VamosDoc, registry: BlockRegistry, what: { node: BlockNode } | { id: string }, target: ContainerRef, index?: number): PlacementCheck {
  try {
    if ("id" in what) moveNode(doc, what.id, target, index, { registry });
    else insertNode(doc, what.node, target, index, { registry });
    return { ok: true };
  } catch (e) {
    if (e instanceof DocOpError) return { ok: false, reason: e.message, code: e.code };
    throw e;
  }
}

/** A probe node of `type` with a throw-away id (placement checks). */
export function probeNode(type: string): BlockNode {
  return { id: `probe_${type.replace(/[^A-Za-z0-9]/g, "")}`.slice(0, 60), type };
}

export interface NewNodeOptions {
  locale?: string;
  /** Placeholder copy for empty text blocks. */
  text?: { heading: string; paragraph: string; listItem: string; quote: string };
  newId?: () => string;
}

/**
 * A ready-to-insert node for the inserter. Text blocks get placeholder copy; layout blocks whose
 * only slot takes one layout type (columns → column) start with two empty children so the editor
 * sees columns straight away.
 */
export function newNodeFor(registry: BlockRegistry, type: string, opts: NewNodeOptions = {}): BlockNode {
  const id = (opts.newId ?? newBlockId)();
  if (isCoreTextType(type) && !registry.has(type)) {
    const text = opts.text ?? { heading: "Heading", paragraph: "Text", listItem: "Item", quote: "Quote" };
    switch (type) {
      case "heading":
        return { id, type, props: { level: 2 }, content: [{ text: text.heading }] };
      case "paragraph":
        return { id, type, content: [{ text: text.paragraph }] };
      case "list":
        return { id, type, props: { ordered: false }, slots: { items: [{ id: (opts.newId ?? newBlockId)(), type: "list-item", content: [{ text: text.listItem }] }] } };
      case "quote":
        return { id, type, content: [{ text: text.quote }] };
      case "code":
        return { id, type, content: [{ text: "" }] };
      default:
        return createNode(registry, type, { id, locale: opts.locale });
    }
  }
  const node = createNode(registry, type, { id, locale: opts.locale });
  const def = registry.get(type);
  for (const [slot, spec] of Object.entries(def?.slots ?? {})) {
    const only = spec.allow?.length === 1 ? registry.get(spec.allow[0]!) : undefined;
    if (!only?.slots) continue;
    const want = Math.max(spec.min ?? 0, Math.min(2, spec.max ?? 2));
    const children = node.slots?.[slot] ?? [];
    while (children.length < want) children.push(createNode(registry, only.type, { id: (opts.newId ?? newBlockId)(), locale: opts.locale }));
    node.slots = { ...node.slots, [slot]: children };
  }
  return node;
}

/** Region a block type lives in at the top level. */
export function regionOf(registry: BlockRegistry, type: string): DocRegion {
  if (type === GLOBAL_SECTION_TYPE || isCoreTextType(type)) return "body";
  return (defOf(registry, type)?.region ?? "body") as DocRegion;
}

export interface InsertTarget {
  container: ContainerRef;
  /** Default: end. */
  index?: number;
}

/**
 * Where a new block goes when the user clicks a widget without choosing a spot: inside the
 * selected layout block (end of its first slot that accepts it), else right after the selection
 * (or the nearest ancestor that can take it), else at the end of its region.
 */
export function defaultInsertTarget(doc: VamosDoc, registry: BlockRegistry, selectedId: string | null, node: BlockNode): InsertTarget {
  const fallback: InsertTarget = { container: { region: regionOf(registry, node.type) } };
  if (!selectedId) return fallback;
  const loc = findNode(doc, selectedId);
  if (!loc) return fallback;
  for (const slot of slotNames(registry, loc.node)) {
    const c: ContainerRef = { parentId: loc.node.id, slot };
    if (checkPlacement(doc, registry, { node }, c).ok) return { container: c };
  }
  const chain = [loc.node, ...[...loc.ancestors].reverse()];
  for (const n of chain) {
    const at = findNode(doc, n.id)!;
    const t: InsertTarget = { container: at.container, index: at.index + 1 };
    if (checkPlacement(doc, registry, { node }, t.container, t.index).ok) return t;
  }
  return fallback;
}

/** Walk order of every node id (header, body, footer, overlay; depth first). */
export function walkOrder(doc: VamosDoc): string[] {
  const ids: string[] = [];
  walkDoc(doc, ({ node }) => void ids.push(node.id));
  return ids;
}

/** Previous / next node in walk order (arrow keys). */
export function stepSelection(doc: VamosDoc, id: string | null, dir: -1 | 1): string | null {
  const order = walkOrder(doc);
  if (!order.length) return null;
  if (!id) return dir === 1 ? order[0]! : order[order.length - 1]!;
  const i = order.indexOf(id);
  if (i < 0) return order[0]!;
  return order[Math.max(0, Math.min(order.length - 1, i + dir))]!;
}

/** The parent block id (Esc). */
export function parentOf(doc: VamosDoc, id: string): string | null {
  const loc = findNode(doc, id);
  return loc?.ancestors.at(-1)?.id ?? null;
}

/** Outermost first, the node itself last (breadcrumb). */
export function lineage(doc: VamosDoc, id: string): BlockNode[] {
  const loc = findNode(doc, id);
  return loc ? [...loc.ancestors, loc.node] : [];
}

/** What to select after `id` is removed: next sibling, previous sibling, else the parent. */
export function selectionAfterRemove(doc: VamosDoc, id: string): string | null {
  const loc = findNode(doc, id);
  if (!loc) return null;
  const list = getContainer(doc, loc.container) ?? [];
  return list[loc.index + 1]?.id ?? list[loc.index - 1]?.id ?? loc.ancestors.at(-1)?.id ?? null;
}
