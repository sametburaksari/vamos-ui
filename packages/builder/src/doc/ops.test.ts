import { describe, expect, it } from "vitest";
import { BlockIdSchema } from "@vamos-ui/react/blocks/schema";
import { sampleDoc, testRegistry as registry } from "../test-fixtures";
import {
  DocOpError,
  GLOBAL_SECTION_TYPE,
  collectIds,
  createNode,
  duplicateNode,
  findNode,
  getNodeAtPath,
  getProp,
  insertNode,
  moveNode,
  removeNode,
  setAnchor,
  setHidden,
  setLabel,
  setSchedule,
  setTheme,
  setVariant,
  unwrapNode,
  updateProps,
  validateDoc,
  wrapNodes,
} from "./ops";
import { newBlockId } from "./ids";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DocOpError) return e.code;
    throw e;
  }
  return "ok";
};

describe("ids", () => {
  it("newBlockId matches BlockIdSchema and is unique", () => {
    const ids = new Set(Array.from({ length: 500 }, () => newBlockId()));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(BlockIdSchema.safeParse(id).success).toBe(true);
  });
});

describe("find", () => {
  it("finds nested nodes with container, region, ancestors and path", () => {
    const doc = sampleDoc();
    const loc = findNode(doc, "b_text02")!;
    expect(loc.container).toEqual({ parentId: "b_col001", slot: "items" });
    expect(loc.region).toBe("body");
    expect(loc.ancestors.map((a) => a.id)).toEqual(["b_cols01", "b_col001"]);
    expect(getNodeAtPath(doc, loc.path)?.id).toBe("b_text02");
    expect(findNode(doc, "b_nav001")?.region).toBe("header");
    expect(findNode(doc, "nope")).toBeNull();
  });
});

describe("insert / remove / move", () => {
  it("inserts without mutating the input", () => {
    const doc = sampleDoc();
    const before = JSON.stringify(doc);
    const node = createNode(registry, "text-section", { id: "b_new001" });
    const next = insertNode(doc, node, { region: "body" }, 1, { registry });
    expect(JSON.stringify(doc)).toBe(before);
    expect(next.blocks.map((b) => b.id)).toEqual(["b_hero01", "b_new001", "b_text01", "b_cols01"]);
    expect(next.blocks[0]).toBe(doc.blocks[0]); // structural sharing
  });

  it("createNode uses sample props, version and default variant", () => {
    const hero = createNode(registry, "hero");
    expect(hero.variant).toBe("centered");
    expect(hero.v).toBe(1);
    expect(hero.props?.title).toBe("Fresh bread every *morning*");
    const cols = createNode(registry, "columns");
    expect(cols.slots?.items).toHaveLength(1);
    expect(cols.slots?.items?.[0]?.type).toBe("column");
  });

  it("enforces regions, slot allow-lists and max", () => {
    const doc = sampleDoc();
    expect(code(() => insertNode(doc, createNode(registry, "navbar"), { region: "body" }, 0, { registry }))).toBe("region_mismatch");
    expect(code(() => insertNode(doc, createNode(registry, "hero"), { region: "header" }, 0, { registry }))).toBe("region_mismatch");
    expect(code(() => insertNode(doc, createNode(registry, "text-section"), { parentId: "b_cols01", slot: "items" }, 0, { registry }))).toBe("not_allowed");
    expect(code(() => insertNode(doc, createNode(registry, "navbar"), { parentId: "b_col002", slot: "items" }, 0, { registry }))).toBe("not_allowed");
    expect(code(() => insertNode(doc, createNode(registry, "text-section"), { parentId: "b_hero01", slot: "items" }, 0, { registry }))).toBe("not_allowed");
    expect(code(() => insertNode(doc, createNode(registry, "text-section"), { parentId: "b_col001", slot: "aside" }, 0, { registry }))).toBe("unknown_slot");
    const full = insertNode(doc, createNode(registry, "column"), { parentId: "b_cols01", slot: "items" }, undefined, { registry });
    expect(code(() => insertNode(full, createNode(registry, "column"), { parentId: "b_cols01", slot: "items" }, undefined, { registry }))).toBe("slot_full");
    expect(code(() => insertNode(doc, { id: "b_hero01", type: "hero", props: { title: "x" } }, { region: "body" }))).toBe("duplicate_id");
    expect(code(() => insertNode(doc, { id: "x", type: "hero" }, { region: "body" }))).toBe("invalid_id");
    expect(code(() => insertNode(doc, { id: "b_unk001", type: "mystery" }, { region: "body" }, 0, { registry }))).toBe("unknown_type");
    // a global section reference goes anywhere
    expect(code(() => insertNode(doc, { id: "b_glob01", type: GLOBAL_SECTION_TYPE, props: { ref: "sec_1" } }, { region: "footer" }, 0, { registry }))).toBe("ok");
  });

  it("respects slot min on remove and on move out of a slot", () => {
    const doc = sampleDoc();
    const one = removeNode(doc, "b_col002", { registry });
    expect(code(() => removeNode(one, "b_col001", { registry }))).toBe("slot_min");
    expect(code(() => removeNode(one, "b_col001"))).toBe("ok"); // no registry → structural only
  });

  it("moves within a list, across slots and across regions", () => {
    const doc = sampleDoc();
    const reordered = moveNode(doc, "b_hero01", { region: "body" }, 2, { registry });
    expect(reordered.blocks.map((b) => b.id)).toEqual(["b_text01", "b_cols01", "b_hero01"]);
    const intoSlot = moveNode(doc, "b_text01", { parentId: "b_col002", slot: "items" }, 0, { registry });
    expect(findNode(intoSlot, "b_text01")?.container).toEqual({ parentId: "b_col002", slot: "items" });
    expect(intoSlot.blocks.map((b) => b.id)).toEqual(["b_hero01", "b_cols01"]);
    const outOfSlot = moveNode(doc, "b_text02", { region: "body" }, 0, { registry });
    expect(outOfSlot.blocks[0]?.id).toBe("b_text02");
    expect(findNode(outOfSlot, "b_col001")?.node.slots?.items).toEqual([]);
    expect(code(() => moveNode(doc, "b_nav001", { region: "body" }, 0, { registry }))).toBe("region_mismatch");
  });

  it("refuses to move a node into itself", () => {
    const doc = sampleDoc();
    expect(code(() => moveNode(doc, "b_col001", { parentId: "b_col001", slot: "items" }))).toBe("cycle");
    expect(code(() => moveNode(doc, "b_cols01", { parentId: "b_col002", slot: "items" }))).toBe("cycle");
  });
});

describe("duplicate", () => {
  it("deep-copies with fresh ids after the original", () => {
    const doc = sampleDoc();
    const { doc: next, id } = duplicateNode(doc, "b_col001", { registry });
    const loc = findNode(next, id)!;
    expect(loc.index).toBe(1);
    expect(loc.node.slots?.items?.[0]?.id).not.toBe("b_text02");
    const ids = collectIds(next);
    expect(new Set(ids).size).toBe(ids.length);
    expect(validateDoc(next, registry).ok).toBe(true);
  });

  it("drops anchors on the copy", () => {
    const doc = setAnchor(sampleDoc(), "b_text01", "hours");
    const { doc: next, id } = duplicateNode(doc, "b_text01");
    expect(findNode(next, id)?.node.anchor).toBeUndefined();
  });
});

describe("props and node fields", () => {
  it("updates props by path immutably, deleting on undefined", () => {
    const doc = sampleDoc();
    const a = updateProps(doc, "b_hero01", "props.lead", "Since 1998.");
    expect(getProp(findNode(a, "b_hero01")!.node, "lead")).toBe("Since 1998.");
    const b = updateProps(a, "b_hero01", ["items", 0, "q"], "When?");
    expect(findNode(b, "b_hero01")!.node.props).toMatchObject({ items: [{ q: "When?" }] });
    const c = updateProps(b, "b_hero01", "lead", undefined);
    expect("lead" in (findNode(c, "b_hero01")!.node.props ?? {})).toBe(false);
    expect(findNode(doc, "b_hero01")!.node.props?.lead).toBeUndefined();
    expect(code(() => updateProps(doc, "b_hero01", "__proto__.x", 1))).toBe("invalid_value");
    expect(code(() => updateProps(doc, "missing", "x", 1))).toBe("not_found");
  });

  it("sets variant, theme, anchor, hidden and schedule with checks", () => {
    let doc = sampleDoc();
    doc = setVariant(doc, "b_hero01", "split", { registry });
    expect(findNode(doc, "b_hero01")?.node.variant).toBe("split");
    expect(code(() => setVariant(doc, "b_hero01", "diagonal", { registry }))).toBe("invalid_value");
    doc = setTheme(doc, "b_text01", { mode: "dark", surface: "surface-2" }, { registry });
    expect(findNode(doc, "b_text01")?.node.theme).toEqual({ mode: "dark", surface: "surface-2" });
    expect(code(() => setTheme(doc, "b_text01", { surface: "media" }))).toBe("invalid_value");
    expect(code(() => setTheme(doc, "b_nav001", { mode: "dark" }, { registry }))).toBe("not_supported");
    doc = setTheme(doc, "b_text01", undefined);
    expect(findNode(doc, "b_text01")?.node.theme).toBeUndefined();
    doc = setAnchor(doc, "b_text01", "opening-hours");
    expect(code(() => setAnchor(doc, "b_hero01", "opening-hours"))).toBe("invalid_value");
    expect(code(() => setAnchor(doc, "b_hero01", "Bad Anchor"))).toBe("invalid_value");
    doc = setLabel(doc, "b_hero01", "  Spring   banner ");
    expect(findNode(doc, "b_hero01")?.node.label).toBe("Spring banner");
    expect(findNode(doc, "b_hero01")?.node.props).toEqual({ title: "Fresh bread every *morning*" });
    expect(validateDoc(doc, registry).ok).toBe(true);
    expect(code(() => setLabel(doc, "b_hero01", "x".repeat(81)))).toBe("invalid_value");
    doc = setLabel(doc, "b_hero01", "   ");
    expect("label" in findNode(doc, "b_hero01")!.node).toBe(false);
    doc = setHidden(doc, "b_text01", true);
    expect(findNode(doc, "b_text01")?.node.hidden).toBe(true);
    doc = setHidden(doc, "b_text01", false);
    expect(findNode(doc, "b_text01")?.node.hidden).toBeUndefined();
    doc = setSchedule(doc, "b_text01", { from: "2026-12-24T00:00:00+03:00", until: "2026-12-27T00:00:00+03:00" });
    expect(findNode(doc, "b_text01")?.node.schedule?.from).toBe("2026-12-24T00:00:00+03:00");
    expect(code(() => setSchedule(doc, "b_text01", { from: "2026-12-27T00:00:00Z", until: "2026-12-24T00:00:00Z" }))).toBe("invalid_value");
    expect(code(() => setSchedule(doc, "b_text01", { from: "tomorrow" }))).toBe("invalid_value");
  });
});

describe("wrap / unwrap", () => {
  it("wraps siblings in a container at the first position and unwraps back", () => {
    const doc = sampleDoc();
    const { doc: wrapped, id } = wrapNodes(doc, ["b_text01", "b_hero01"], { type: "container" }, { registry });
    expect(wrapped.blocks.map((b) => b.id)).toEqual([id, "b_cols01"]);
    expect(findNode(wrapped, id)?.node.slots?.items?.map((n) => n.id)).toEqual(["b_hero01", "b_text01"]);
    expect(validateDoc(wrapped, registry).ok).toBe(true);
    const back = unwrapNode(wrapped, id, { registry });
    expect(back.blocks.map((b) => b.id)).toEqual(["b_hero01", "b_text01", "b_cols01"]);
  });

  it("rejects non-siblings and disallowed children", () => {
    const doc = sampleDoc();
    expect(code(() => wrapNodes(doc, ["b_text01", "b_text02"], { type: "container" }, { registry }))).toBe("not_siblings");
    expect(code(() => wrapNodes(doc, ["b_text01"], { type: "columns" }, { registry }))).toBe("not_allowed");
    // unwrapping a column inside columns would put text-sections into an allow-listed slot
    expect(code(() => unwrapNode(doc, "b_col001", { registry }))).toBe("not_allowed");
  });
});

describe("validateDoc", () => {
  it("accepts the sample and reports structural problems", () => {
    expect(validateDoc(sampleDoc(), registry)).toEqual({ ok: true, issues: [] });
    const bad = sampleDoc();
    bad.blocks.push({ id: "b_hero01", type: "hero", v: 1, props: { title: "Twice" } });
    bad.blocks.push({ id: "b_nav002", type: "navbar", v: 1, props: { brand: "x" } });
    const r = validateDoc(bad, registry);
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(["duplicate_id", "region_mismatch"]));
  });

  it("reports invalid props through the registry schema", () => {
    const bad = sampleDoc();
    bad.blocks[0] = { ...bad.blocks[0]!, props: { title: 42 } };
    const r = validateDoc(bad, registry);
    expect(r.ok).toBe(false);
    expect(r.issues.some((i) => i.code === "schema")).toBe(true);
  });
});
