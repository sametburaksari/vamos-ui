// Pure operations on a VamosDoc (BLOCK-FORMAT.md). Every function returns a NEW doc and never
// mutates its input, so a React UI can keep docs in state and an undo history can keep old ones.
// When a registry is passed, placements are checked against block regions and `SlotSpec`
// (allow / min / max); without one only structural rules apply (ids, cycles).

import { AnchorSchema, BlockThemeSchema, ScheduleSchema, VamosDocSchema, defineBlock, isCoreTextType, z } from "@vamos-ui/react/blocks/schema";
import type { BlockNode, BlockRegistry, BlockTheme, BlockSchedule, VamosDoc, AnyBlockDefinition, SlotSpec } from "@vamos-ui/react/blocks/schema";
import { isBlockId, newBlockId } from "./ids";

export type DocRegion = "body" | "header" | "footer" | "overlay";
export const DOC_REGIONS: readonly DocRegion[] = ["body", "header", "footer", "overlay"];

/** Where a list of nodes lives: a page region, or a named slot of a parent node. */
export type ContainerRef = { region: DocRegion } | { parentId: string; slot: string };

/** Path from the doc root: `["blocks", 0, "slots", "items", 2]`, `["layout", "header", 0]`. */
export type NodePath = (string | number)[];

export interface NodeLocation {
  node: BlockNode;
  container: ContainerRef;
  index: number;
  /** Top-level region the node belongs to. */
  region: DocRegion;
  /** Outermost first. */
  ancestors: BlockNode[];
  path: NodePath;
}

export type DocOpErrorCode =
  | "not_found"
  | "duplicate_id"
  | "invalid_id"
  | "unknown_type"
  | "region_mismatch"
  | "unknown_slot"
  | "not_allowed"
  | "slot_full"
  | "slot_min"
  | "cycle"
  | "not_siblings"
  | "invalid_value"
  | "not_supported";

export class DocOpError extends Error {
  constructor(
    readonly code: DocOpErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DocOpError";
  }
}

export interface OpOptions {
  /** Enables region / slot / variant checks. */
  registry?: BlockRegistry;
  /** Id generator for new nodes (tests). Default `newBlockId`. */
  newId?: () => string;
}

// ---------------------------------------------------------------------------------------------
// Linked global sections

/** Node type that points at a library section (`props.ref`); expanded on the public site. */
export const GLOBAL_SECTION_TYPE = "global-section";

/** Schema-only definition so registries and validators accept `global-section` nodes. */
export const globalSectionBlock = defineBlock({
  type: GLOBAL_SECTION_TYPE,
  version: 1,
  title: "Global section",
  description: "A linked section from the library. Edits to the section show up on every page that uses it.",
  category: "layout",
  schema: z.object({ ref: z.string().min(1) }),
  supports: { anchor: false, theme: false, spacing: false },
});

const withGlobal = new WeakMap<BlockRegistry, BlockRegistry>();
/** The registry plus `global-section` (cached). */
export function registryWithGlobals(registry: BlockRegistry): BlockRegistry {
  if (registry.has(GLOBAL_SECTION_TYPE)) return registry;
  let r = withGlobal.get(registry);
  if (!r) withGlobal.set(registry, (r = registry.extend([globalSectionBlock as unknown as AnyBlockDefinition])));
  return r;
}

// ---------------------------------------------------------------------------------------------
// Reading

function regionList(doc: VamosDoc, region: DocRegion): BlockNode[] | undefined {
  return region === "body" ? doc.blocks : doc.layout?.[region];
}

function regionPath(region: DocRegion): NodePath {
  return region === "body" ? ["blocks"] : ["layout", region];
}

/** Visits every node depth-first (regions in order body, header, footer, overlay). Return `false` to stop. */
export function walkDoc(doc: VamosDoc, visit: (loc: NodeLocation) => void | false): void {
  let stopped = false;
  const walk = (list: BlockNode[], container: ContainerRef, region: DocRegion, ancestors: BlockNode[], path: NodePath) => {
    for (let i = 0; i < list.length && !stopped; i++) {
      const node = list[i]!;
      const p = [...path, i];
      if (visit({ node, container, index: i, region, ancestors, path: p }) === false) {
        stopped = true;
        return;
      }
      for (const [slot, children] of Object.entries(node.slots ?? {})) {
        if (stopped) return;
        walk(children, { parentId: node.id, slot }, region, [...ancestors, node], [...p, "slots", slot]);
      }
    }
  };
  for (const region of DOC_REGIONS) {
    const list = regionList(doc, region);
    if (list && !stopped) walk(list, { region }, region, [], regionPath(region));
  }
}

/** Locates a node by id. */
export function findNode(doc: VamosDoc, id: string): NodeLocation | null {
  let found: NodeLocation | null = null;
  walkDoc(doc, (loc) => {
    if (loc.node.id === id) {
      found = loc;
      return false;
    }
  });
  return found;
}

/** The node at a `NodePath` (or null). */
export function getNodeAtPath(doc: VamosDoc, path: NodePath): BlockNode | null {
  let cur: unknown = doc;
  for (const step of path) {
    if (cur === null || typeof cur !== "object") return null;
    cur = (cur as Record<string | number, unknown>)[step];
  }
  return cur && typeof cur === "object" && typeof (cur as BlockNode).id === "string" && typeof (cur as BlockNode).type === "string" ? (cur as BlockNode) : null;
}

/** Every node id in the doc, in walk order. */
export function collectIds(doc: VamosDoc): string[] {
  const ids: string[] = [];
  walkDoc(doc, ({ node }) => void ids.push(node.id));
  return ids;
}

/** The nodes of a container (a copy of the array reference is NOT made — treat as read-only). */
export function getContainer(doc: VamosDoc, container: ContainerRef): BlockNode[] | null {
  if ("region" in container) return regionList(doc, container.region) ?? [];
  const parent = findNode(doc, container.parentId);
  if (!parent) return null;
  return parent.node.slots?.[container.slot] ?? [];
}

// ---------------------------------------------------------------------------------------------
// Immutable writers

/** Replaces the node with `id` by `fn(node)`; rebuilds only the ancestors. */
export function mapNode(doc: VamosDoc, id: string, fn: (node: BlockNode) => BlockNode): VamosDoc {
  let hit = false;
  const mapList = (list: BlockNode[]): BlockNode[] => {
    let out: BlockNode[] | undefined;
    for (let i = 0; i < list.length && !hit; i++) {
      const node = list[i]!;
      let next: BlockNode = node;
      if (node.id === id) {
        hit = true;
        next = fn(node);
      } else if (node.slots) {
        let slots: Record<string, BlockNode[]> | undefined;
        for (const [k, children] of Object.entries(node.slots)) {
          if (hit) break;
          const mapped = mapList(children);
          if (mapped !== children) (slots ??= { ...node.slots })[k] = mapped;
        }
        if (slots) next = { ...node, slots };
      }
      if (next !== node) (out ??= [...list])[i] = next;
    }
    return out ?? list;
  };
  let next: VamosDoc = doc;
  for (const region of DOC_REGIONS) {
    if (hit) break;
    const list = regionList(doc, region);
    if (!list) continue;
    const mapped = mapList(list);
    if (mapped !== list) next = setRegion(next, region, mapped);
  }
  if (!hit) throw new DocOpError("not_found", `No block with id "${id}".`);
  return next;
}

function setRegion(doc: VamosDoc, region: DocRegion, list: BlockNode[]): VamosDoc {
  if (region === "body") return { ...doc, blocks: list };
  return { ...doc, layout: { ...doc.layout, [region]: list } };
}

function updateContainer(doc: VamosDoc, container: ContainerRef, fn: (list: BlockNode[]) => BlockNode[]): VamosDoc {
  if ("region" in container) return setRegion(doc, container.region, fn(regionList(doc, container.region) ?? []));
  return mapNode(doc, container.parentId, (parent) => ({ ...parent, slots: { ...parent.slots, [container.slot]: fn(parent.slots?.[container.slot] ?? []) } }));
}

const sameContainer = (a: ContainerRef, b: ContainerRef) =>
  "region" in a ? "region" in b && a.region === b.region : "parentId" in b && a.parentId === b.parentId && a.slot === b.slot;

// ---------------------------------------------------------------------------------------------
// Placement rules

const CORE_SLOTS: Record<string, Record<string, readonly string[]>> = {
  list: { items: ["list-item"] },
  "list-item": { items: ["list"] },
  quote: { items: ["paragraph"] },
};

function defOf(registry: BlockRegistry | undefined, type: string): AnyBlockDefinition | undefined {
  return registry ? registryWithGlobals(registry).get(type) : undefined;
}

/** Region a block type may live in at the top level. Core text types and global sections: body (global sections: any). */
function regionOfType(registry: BlockRegistry, type: string): DocRegion | "any" {
  if (type === GLOBAL_SECTION_TYPE) return "any";
  const def = defOf(registry, type);
  return def ? def.region : "body";
}

/** The slot rules for `parent.slots[slot]`, or a reason why the slot does not exist. */
export function slotSpecOf(registry: BlockRegistry, parent: BlockNode, slot: string): SlotSpec | DocOpError {
  const def = defOf(registry, parent.type);
  if (def && !isCoreTextType(parent.type)) {
    const spec = def.slots?.[slot];
    if (!spec) return new DocOpError(def.slots ? "unknown_slot" : "not_allowed", def.slots ? `"${parent.type}" has no slot "${slot}".` : `"${parent.type}" does not take child blocks.`);
    return spec;
  }
  const core = CORE_SLOTS[parent.type];
  if (core?.[slot]) return { allow: core[slot] };
  return new DocOpError("not_allowed", `"${parent.type}" does not take child blocks in "${slot}".`);
}

interface PlacementContext {
  /** Node being moved: excluded from counts in its current container. */
  movingId?: string;
  /** How many nodes are being added (wrap/unwrap). Default 1. */
  adding?: number;
}

function checkPlacement(doc: VamosDoc, node: BlockNode, container: ContainerRef, registry: BlockRegistry | undefined, ctx: PlacementContext = {}): void {
  let region: DocRegion;
  let list: BlockNode[];
  let spec: SlotSpec | undefined;
  if ("region" in container) {
    region = container.region;
    list = regionList(doc, region) ?? [];
  } else {
    const parent = findNode(doc, container.parentId);
    if (!parent) throw new DocOpError("not_found", `No block with id "${container.parentId}".`);
    if (ctx.movingId && (parent.node.id === ctx.movingId || parent.ancestors.some((a) => a.id === ctx.movingId))) throw new DocOpError("cycle", "A block cannot be moved into itself.");
    region = parent.region;
    list = parent.node.slots?.[container.slot] ?? [];
    if (registry) {
      const s = slotSpecOf(registry, parent.node, container.slot);
      if (s instanceof DocOpError) throw s;
      spec = s;
    }
  }
  if (!registry) return;
  const reg = registryWithGlobals(registry);
  if (!reg.knows(node.type)) throw new DocOpError("unknown_type", `Unknown block type "${node.type}".`);
  if ("region" in container) {
    const allowed = regionOfType(registry, node.type);
    if (allowed !== "any" && allowed !== region) throw new DocOpError("region_mismatch", `"${node.type}" belongs in the ${allowed} region, not ${region}.`);
  } else if (spec) {
    if (spec.allow) {
      if (!spec.allow.includes(node.type)) throw new DocOpError("not_allowed", `"${node.type}" is not allowed here (allowed: ${spec.allow.join(", ")}).`);
    } else {
      const allowed = regionOfType(registry, node.type);
      if (allowed !== "any" && allowed !== "body") throw new DocOpError("not_allowed", `"${node.type}" is a ${allowed} block and cannot be nested.`);
    }
    if (spec.max !== undefined) {
      const count = list.filter((n) => n.id !== ctx.movingId).length;
      if (count + (ctx.adding ?? 1) > spec.max) throw new DocOpError("slot_full", `This slot takes at most ${spec.max} block(s).`);
    }
  }
}

function checkRemoval(doc: VamosDoc, loc: NodeLocation, registry: BlockRegistry | undefined, removing = 1): void {
  if (!registry || "region" in loc.container) return;
  const parent = loc.ancestors[loc.ancestors.length - 1]!;
  const spec = slotSpecOf(registry, parent, loc.container.slot);
  if (spec instanceof DocOpError) return; // an invalid slot may always be emptied
  const list = parent.slots?.[loc.container.slot] ?? [];
  if (spec.min !== undefined && list.length - removing < spec.min) throw new DocOpError("slot_min", `This slot needs at least ${spec.min} block(s).`);
}

function assertIdsFree(doc: VamosDoc, node: BlockNode): void {
  const existing = new Set(collectIds(doc));
  const walk = (n: BlockNode) => {
    if (!isBlockId(n.id)) throw new DocOpError("invalid_id", `Invalid block id "${n.id}".`);
    if (existing.has(n.id)) throw new DocOpError("duplicate_id", `Block id "${n.id}" is already used.`);
    existing.add(n.id);
    for (const children of Object.values(n.slots ?? {})) children.forEach(walk);
  };
  walk(node);
}

const clampIndex = (index: number | undefined, length: number) => (index === undefined || index > length || index < 0 ? length : Math.floor(index));

// ---------------------------------------------------------------------------------------------
// Operations

/** A new node of `type` with the block's sample props, current version and default variant. */
export function createNode(registry: BlockRegistry, type: string, opts: { variant?: string; id?: string; locale?: string } = {}): BlockNode {
  const def = defOf(registry, type);
  const id = opts.id ?? newBlockId();
  if (!def) {
    if (isCoreTextType(type)) return type === "divider" ? { id, type } : { id, type, content: [] };
    throw new DocOpError("unknown_type", `Unknown block type "${type}".`);
  }
  const variant = opts.variant ?? def.defaultVariant ?? def.variants?.[0];
  const node: BlockNode = { id, type, v: def.version, props: structuredClone(def.sample(variant, opts.locale) ?? {}) as Record<string, unknown> };
  if (variant) node.variant = variant;
  if (def.slots) {
    node.slots = {};
    for (const [name, spec] of Object.entries(def.slots)) {
      const children: BlockNode[] = [];
      const first = spec.allow?.[0];
      for (let i = 0; i < (spec.min ?? 0) && first; i++) children.push(createNode(registry, first, { locale: opts.locale }));
      node.slots[name] = children;
    }
  }
  return node;
}

/** Inserts `node` into a region or slot at `index` (default: end). */
export function insertNode(doc: VamosDoc, node: BlockNode, target: ContainerRef, index?: number, opts: OpOptions = {}): VamosDoc {
  assertIdsFree(doc, node);
  checkPlacement(doc, node, target, opts.registry);
  return updateContainer(doc, target, (list) => {
    const out = [...list];
    out.splice(clampIndex(index, list.length), 0, node);
    return out;
  });
}

/** Removes a node (and its children). */
export function removeNode(doc: VamosDoc, id: string, opts: OpOptions = {}): VamosDoc {
  const loc = findNode(doc, id);
  if (!loc) throw new DocOpError("not_found", `No block with id "${id}".`);
  checkRemoval(doc, loc, opts.registry);
  return updateContainer(doc, loc.container, (list) => list.filter((n) => n.id !== id));
}

/**
 * Moves a node to `target` at `index`. The index is the position in the target list as it looks
 * AFTER the node was taken out (so moving within one list behaves like array reordering).
 */
export function moveNode(doc: VamosDoc, id: string, target: ContainerRef, index?: number, opts: OpOptions = {}): VamosDoc {
  const loc = findNode(doc, id);
  if (!loc) throw new DocOpError("not_found", `No block with id "${id}".`);
  const same = sameContainer(loc.container, target);
  checkPlacement(doc, loc.node, target, opts.registry, { movingId: id });
  if (!same) checkRemoval(doc, loc, opts.registry);
  const without = updateContainer(doc, loc.container, (list) => list.filter((n) => n.id !== id));
  return updateContainer(without, target, (list) => {
    const out = [...list];
    out.splice(clampIndex(index, list.length), 0, loc.node);
    return out;
  });
}

/** Deep copy with fresh ids for the node and every descendant. */
export function cloneWithFreshIds(node: BlockNode, newId: () => string = newBlockId): BlockNode {
  const copy: BlockNode = structuredClone(node);
  const walk = (n: BlockNode) => {
    n.id = newId();
    for (const children of Object.values(n.slots ?? {})) children.forEach(walk);
  };
  walk(copy);
  return copy;
}

/** Inserts a fresh-id deep copy right after the original. Returns the new doc and the copy's id. */
export function duplicateNode(doc: VamosDoc, id: string, opts: OpOptions = {}): { doc: VamosDoc; id: string } {
  const loc = findNode(doc, id);
  if (!loc) throw new DocOpError("not_found", `No block with id "${id}".`);
  const copy = cloneWithFreshIds(loc.node, opts.newId);
  if (copy.anchor) delete copy.anchor; // anchors must stay unique
  return { doc: insertNode(doc, copy, loc.container, loc.index + 1, opts), id: copy.id };
}

/** Splits `"props.items.0.q"` / `"items.0.q"` / `["items", 0, "q"]` into keys relative to `props`. */
export function propPath(path: string | readonly (string | number)[]): (string | number)[] {
  const parts = typeof path === "string" ? path.split(".").filter(Boolean) : [...path];
  if (parts[0] === "props") parts.shift();
  return parts.map((p) => (typeof p === "string" && /^\d+$/.test(p) ? Number(p) : p));
}

function setIn(target: unknown, keys: (string | number)[], value: unknown): unknown {
  if (keys.length === 0) return value;
  const [head, ...rest] = keys;
  if (typeof head === "number") {
    const arr = Array.isArray(target) ? [...target] : [];
    if (rest.length === 0 && value === undefined) arr.splice(head, 1);
    else arr[head] = setIn(arr[head], rest, value);
    return arr;
  }
  const obj = target && typeof target === "object" && !Array.isArray(target) ? { ...(target as Record<string, unknown>) } : {};
  if (rest.length === 0 && value === undefined) delete obj[head!];
  else obj[head!] = setIn(obj[head!], rest, value);
  return obj;
}

/** Reads `props` at a path. */
export function getProp(node: BlockNode, path: string | readonly (string | number)[]): unknown {
  let cur: unknown = node.props;
  for (const k of propPath(path)) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string | number, unknown>)[k];
  }
  return cur;
}

/** Sets one prop by path (`"title"`, `"items.2.q"`, `"props.title"`). `undefined` deletes it. */
export function updateProps(doc: VamosDoc, id: string, path: string | readonly (string | number)[], value: unknown): VamosDoc {
  const keys = propPath(path);
  if (keys.length === 0) throw new DocOpError("invalid_value", "A prop path is required.");
  if (keys.some((k) => k === "__proto__" || k === "constructor" || k === "prototype")) throw new DocOpError("invalid_value", "Invalid prop path.");
  return mapNode(doc, id, (node) => ({ ...node, props: setIn(node.props ?? {}, keys, value) as Record<string, unknown> }));
}

/** Shallow-merges several props at once. */
export function patchProps(doc: VamosDoc, id: string, patch: Record<string, unknown>): VamosDoc {
  return mapNode(doc, id, (node) => {
    const props = { ...(node.props ?? {}) };
    for (const [k, v] of Object.entries(patch)) {
      if (k === "__proto__") continue;
      if (v === undefined) delete props[k];
      else props[k] = v;
    }
    return { ...node, props };
  });
}

function setOrDelete<K extends keyof BlockNode>(node: BlockNode, key: K, value: BlockNode[K] | undefined): BlockNode {
  const next = { ...node };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

export function setVariant(doc: VamosDoc, id: string, variant: string | undefined, opts: OpOptions = {}): VamosDoc {
  return mapNode(doc, id, (node) => {
    const def = defOf(opts.registry, node.type);
    if (variant !== undefined && def?.variants && !def.variants.includes(variant)) throw new DocOpError("invalid_value", `"${node.type}" has no variant "${variant}".`);
    return setOrDelete(node, "variant", variant);
  });
}

export function setTheme(doc: VamosDoc, id: string, theme: BlockTheme | undefined, opts: OpOptions = {}): VamosDoc {
  if (theme !== undefined) {
    const parsed = BlockThemeSchema.safeParse(theme);
    if (!parsed.success) throw new DocOpError("invalid_value", parsed.error.issues[0]?.message ?? "Invalid theme.");
  }
  return mapNode(doc, id, (node) => {
    if (theme !== undefined && defOf(opts.registry, node.type)?.supports.theme === false) throw new DocOpError("not_supported", `"${node.type}" does not support section themes.`);
    return setOrDelete(node, "theme", theme && Object.keys(theme).length ? theme : undefined);
  });
}

export function setAnchor(doc: VamosDoc, id: string, anchor: string | undefined, opts: OpOptions = {}): VamosDoc {
  if (anchor !== undefined) {
    if (!AnchorSchema.safeParse(anchor).success) throw new DocOpError("invalid_value", "Anchors are lowercase letters, digits and hyphens.");
    let taken = false;
    walkDoc(doc, ({ node }) => {
      if (node.id !== id && node.anchor === anchor) {
        taken = true;
        return false;
      }
    });
    if (taken) throw new DocOpError("invalid_value", `Anchor "#${anchor}" is already used on this page.`);
  }
  return mapNode(doc, id, (node) => {
    if (anchor !== undefined && defOf(opts.registry, node.type)?.supports.anchor === false) throw new DocOpError("not_supported", `"${node.type}" does not support anchors.`);
    return setOrDelete(node, "anchor", anchor || undefined);
  });
}

/** Editor-only block name (navigator, inspector); blank clears it. Max 80 characters. */
export function setLabel(doc: VamosDoc, id: string, label: string | undefined): VamosDoc {
  const clean = label?.replace(/\s+/g, " ").trim() || undefined;
  if (clean && clean.length > 80) throw new DocOpError("invalid_value", "Block names are at most 80 characters.");
  return mapNode(doc, id, (node) => setOrDelete(node, "label", clean));
}

export function setHidden(doc: VamosDoc, id: string, hidden: boolean): VamosDoc {
  return mapNode(doc, id, (node) => setOrDelete(node, "hidden", hidden ? true : undefined));
}

export function setSchedule(doc: VamosDoc, id: string, schedule: BlockSchedule | undefined): VamosDoc {
  if (schedule !== undefined) {
    if (!ScheduleSchema.safeParse(schedule).success) throw new DocOpError("invalid_value", "Schedule times must be ISO date-times with an offset.");
    if (schedule.from && schedule.until && Date.parse(schedule.from) >= Date.parse(schedule.until)) throw new DocOpError("invalid_value", "The schedule must end after it starts.");
  }
  return mapNode(doc, id, (node) => setOrDelete(node, "schedule", schedule && (schedule.from || schedule.until) ? schedule : undefined));
}

/**
 * Wraps sibling nodes (same container) in a new layout node. The wrapper takes the place of the
 * first selected node; the children keep their relative order. Returns the wrapper id.
 */
export function wrapNodes(
  doc: VamosDoc,
  ids: readonly string[],
  wrapper: { type: string; slot?: string; props?: Record<string, unknown>; variant?: string; id?: string },
  opts: OpOptions = {},
): { doc: VamosDoc; id: string } {
  if (ids.length === 0) throw new DocOpError("invalid_value", "Select at least one block to wrap.");
  const locs = ids.map((id) => {
    const l = findNode(doc, id);
    if (!l) throw new DocOpError("not_found", `No block with id "${id}".`);
    return l;
  });
  const container = locs[0]!.container;
  if (!locs.every((l) => sameContainer(l.container, container))) throw new DocOpError("not_siblings", "Only blocks next to each other in one list can be wrapped together.");
  const ordered = [...locs].sort((a, b) => a.index - b.index);
  const def = defOf(opts.registry, wrapper.type);
  const slot = wrapper.slot ?? (def?.slots ? Object.keys(def.slots)[0] : undefined) ?? "items";
  const base: BlockNode = wrapper.props || !opts.registry ? { id: wrapper.id ?? (opts.newId ?? newBlockId)(), type: wrapper.type } : createNode(opts.registry, wrapper.type, { id: wrapper.id ?? (opts.newId ?? newBlockId)(), variant: wrapper.variant });
  const node: BlockNode = { ...base, ...(def ? { v: def.version } : {}), ...(wrapper.props ? { props: wrapper.props } : {}), ...(wrapper.variant ? { variant: wrapper.variant } : {}), slots: { ...base.slots, [slot]: [] } };
  if (findNode(doc, node.id)) throw new DocOpError("duplicate_id", `Block id "${node.id}" is already used.`);
  // Placement of the wrapper itself, then of each child inside it.
  if (opts.registry) {
    checkPlacement(doc, node, container, opts.registry, { movingId: ordered[0]!.node.id });
    const spec = slotSpecOf(opts.registry, node, slot);
    if (spec instanceof DocOpError) throw spec;
    for (const l of ordered) {
      if (spec.allow && !spec.allow.includes(l.node.type)) throw new DocOpError("not_allowed", `"${l.node.type}" is not allowed inside "${wrapper.type}".`);
      if (!spec.allow) {
        const r = regionOfType(opts.registry, l.node.type);
        if (r !== "any" && r !== "body") throw new DocOpError("not_allowed", `"${l.node.type}" cannot be nested.`);
      }
    }
    if (spec.max !== undefined && ordered.length > spec.max) throw new DocOpError("slot_full", `"${wrapper.type}" takes at most ${spec.max} block(s).`);
  }
  node.slots![slot] = ordered.map((l) => l.node);
  const chosen = new Set(ids);
  const first = ordered[0]!.index;
  return {
    doc: updateContainer(doc, container, (list) => {
      const out: BlockNode[] = [];
      list.forEach((n, i) => {
        if (i === first) out.push(node);
        if (!chosen.has(n.id)) out.push(n);
      });
      return out;
    }),
    id: node.id,
  };
}

/** Replaces a layout node by its children (all slots in declared order, or just `slot`). */
export function unwrapNode(doc: VamosDoc, id: string, opts: OpOptions & { slot?: string } = {}): VamosDoc {
  const loc = findNode(doc, id);
  if (!loc) throw new DocOpError("not_found", `No block with id "${id}".`);
  const slots = loc.node.slots ?? {};
  const def = defOf(opts.registry, loc.node.type);
  const order = opts.slot ? [opts.slot] : [...new Set([...Object.keys(def?.slots ?? {}), ...Object.keys(slots)])];
  const children = order.flatMap((s) => slots[s] ?? []);
  if (opts.registry) {
    for (const c of children) checkPlacement(doc, c, loc.container, opts.registry, { movingId: id, adding: children.length });
    if (children.length === 0) checkRemoval(doc, loc, opts.registry);
  }
  return updateContainer(doc, loc.container, (list) => {
    const out = [...list];
    out.splice(loc.index, 1, ...children);
    return out;
  });
}

// ---------------------------------------------------------------------------------------------
// Validation

export interface DocIssue {
  code: string;
  message: string;
  /** Dot path from the doc root ("blocks.0.props.title"). */
  path: string;
  nodeId?: string;
}

/**
 * Validates a doc: format + every block's props (strict registry schema when given) and the
 * structural rules (unique ids and anchors, regions, slot allow/min/max).
 */
export function validateDoc(doc: unknown, registry?: BlockRegistry): { ok: boolean; issues: DocIssue[] } {
  const issues: DocIssue[] = [];
  const schema = registry ? registryWithGlobals(registry).docSchema() : VamosDocSchema;
  const parsed = schema.safeParse(doc);
  if (!parsed.success) {
    for (const i of parsed.error.issues) issues.push({ code: "schema", message: i.message, path: i.path.join(".") });
    if (!doc || typeof doc !== "object" || !Array.isArray((doc as VamosDoc).blocks)) return { ok: false, issues };
  }
  const d = doc as VamosDoc;
  const ids = new Set<string>();
  const anchors = new Set<string>();
  walkDoc(d, (loc) => {
    const { node } = loc;
    const path = loc.path.join(".");
    if (ids.has(node.id)) issues.push({ code: "duplicate_id", message: `Block id "${node.id}" is used twice.`, path, nodeId: node.id });
    ids.add(node.id);
    if (node.anchor) {
      if (anchors.has(node.anchor)) issues.push({ code: "duplicate_anchor", message: `Anchor "#${node.anchor}" is used twice.`, path, nodeId: node.id });
      anchors.add(node.anchor);
    }
    if (!registry) return;
    try {
      const reg = registryWithGlobals(registry);
      if (!reg.knows(node.type)) throw new DocOpError("unknown_type", `Unknown block type "${node.type}".`);
      if ("region" in loc.container) {
        const allowed = regionOfType(registry, node.type);
        if (allowed !== "any" && allowed !== loc.region) throw new DocOpError("region_mismatch", `"${node.type}" belongs in the ${allowed} region, not ${loc.region}.`);
      } else {
        const parent = loc.ancestors[loc.ancestors.length - 1]!;
        const spec = slotSpecOf(registry, parent, loc.container.slot);
        if (spec instanceof DocOpError) throw spec;
        if (spec.allow && !spec.allow.includes(node.type)) throw new DocOpError("not_allowed", `"${node.type}" is not allowed in "${parent.type}.${loc.container.slot}".`);
      }
    } catch (e) {
      if (e instanceof DocOpError) issues.push({ code: e.code, message: e.message, path, nodeId: node.id });
      else throw e;
    }
    const def = registry ? registryWithGlobals(registry).get(node.type) : undefined;
    for (const [slot, spec] of Object.entries(def?.slots ?? {})) {
      const n = node.slots?.[slot]?.length ?? 0;
      if (spec.min !== undefined && n < spec.min) issues.push({ code: "slot_min", message: `"${node.type}.${slot}" needs at least ${spec.min} block(s).`, path, nodeId: node.id });
      if (spec.max !== undefined && n > spec.max) issues.push({ code: "slot_full", message: `"${node.type}.${slot}" takes at most ${spec.max} block(s).`, path, nodeId: node.id });
    }
  });
  return { ok: issues.length === 0, issues };
}

/** An empty doc. */
export function emptyDoc(init: Partial<VamosDoc> = {}): VamosDoc {
  return { version: 1, blocks: [], ...init };
}
