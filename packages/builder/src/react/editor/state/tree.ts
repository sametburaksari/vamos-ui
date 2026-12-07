// Navigator tree: the doc as regions → blocks → slots for the kit `SortableTree`, and the
// mapping from a tree move back to a doc `moveNode`.

import type { BlockNode, BlockRegistry, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { DOC_REGIONS, findNode, type ContainerRef, type DocRegion } from "../../../doc/ops";
import { checkPlacement, nodeLabel, slotNames } from "./blocks";

export interface NavNode {
  id: string;
  kind: "region" | "slot" | "block";
  label: string;
  /** Block type (blocks only). */
  type?: string;
  hidden?: boolean;
  scheduled?: boolean;
  /** The list this node stands for (regions and slots). */
  container?: ContainerRef;
  children?: NavNode[];
}

export const regionNodeId = (r: DocRegion) => `region:${r}`;
export const slotNodeId = (parentId: string, slot: string) => `slot:${parentId}:${slot}`;

export interface TreeLabels {
  region: (r: DocRegion) => string;
  slot: (parent: BlockNode, slot: string, specLabel?: string) => string;
  type?: (type: string) => string | undefined;
}

/**
 * Builds the tree. Body is always listed; header/footer/overlay only when the page has its own
 * (otherwise the site-wide regions apply and are edited in site settings). Blocks with one slot
 * list their children directly; blocks with several slots get a row per slot.
 */
export function buildNavTree(doc: VamosDoc, registry: BlockRegistry, labels: TreeLabels): NavNode[] {
  const block = (node: BlockNode): NavNode => {
    const slots = slotNames(registry, node);
    const out: NavNode = {
      id: node.id,
      kind: "block",
      type: node.type,
      label: nodeLabel(registry, node, labels.type),
      ...(node.hidden ? { hidden: true } : {}),
      ...(node.schedule ? { scheduled: true } : {}),
    };
    if (slots.length === 1) out.children = (node.slots?.[slots[0]!] ?? []).map(block);
    else if (slots.length > 1) {
      const def = registry.get(node.type);
      out.children = slots.map((s) => ({
        id: slotNodeId(node.id, s),
        kind: "slot" as const,
        label: labels.slot(node, s, def?.slots?.[s]?.label),
        container: { parentId: node.id, slot: s },
        children: (node.slots?.[s] ?? []).map(block),
      }));
    }
    return out;
  };
  return DOC_REGIONS.filter((r) => r === "body" || doc.layout?.[r as Exclude<DocRegion, "body">] !== undefined).map((r) => ({
    id: regionNodeId(r),
    kind: "region" as const,
    label: labels.region(r),
    container: { region: r },
    children: (r === "body" ? doc.blocks : doc.layout?.[r as Exclude<DocRegion, "body">] ?? []).map(block),
  }));
}

/** The doc container a tree parent id stands for (`null` = top level: not a valid place for blocks). */
export function containerForTreeParent(doc: VamosDoc, registry: BlockRegistry, parentId: string | null): ContainerRef | null {
  if (!parentId) return null;
  if (parentId.startsWith("region:")) return { region: parentId.slice(7) as DocRegion };
  if (parentId.startsWith("slot:")) {
    const rest = parentId.slice(5);
    const i = rest.lastIndexOf(":");
    return { parentId: rest.slice(0, i), slot: rest.slice(i + 1) };
  }
  const loc = findNode(doc, parentId);
  if (!loc) return null;
  const slots = slotNames(registry, loc.node);
  return slots.length ? { parentId, slot: slots[0]! } : { parentId, slot: "items" };
}

/** Checks a navigator drop: `true` or the reason it is not allowed. */
export function checkTreeMove(doc: VamosDoc, registry: BlockRegistry, id: string, parentId: string | null, index: number, topLevelReason: string): true | string {
  if (id.startsWith("region:") || id.startsWith("slot:")) return topLevelReason;
  const container = containerForTreeParent(doc, registry, parentId);
  if (!container) return topLevelReason;
  const r = checkPlacement(doc, registry, { id }, container, index);
  return r.ok ? true : (r.reason ?? topLevelReason);
}
