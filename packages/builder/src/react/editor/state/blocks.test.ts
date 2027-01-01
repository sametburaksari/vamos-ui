import { describe, expect, it } from "vitest";
import { createRegistry, defineBlock, z } from "@vamos-ui/react/blocks/schema";
import { sampleDoc, testRegistry as registry, columnsBlock, columnBlock, containerBlock, heroBlock } from "../../../test-fixtures";
import { canRename, checkPlacement, defaultInsertTarget, lineage, newNodeFor, nodeLabel, parentOf, selectionAfterRemove, slotNames, stepSelection, walkOrder } from "./blocks";

let n = 0;
const newId = () => `b_t${String(++n).padStart(4, "0")}`;

describe("blocks helpers", () => {
  it("labels: the node's own label, then a label prop, then block title, then humanized type", () => {
    expect(nodeLabel(registry, { id: "b_x001", type: "hero", label: "  Spring banner " })).toBe("Spring banner");
    expect(nodeLabel(registry, { id: "b_x001", type: "container", label: "Price box", props: { label: "Prices" } })).toBe("Price box");
    expect(nodeLabel(registry, { id: "b_x001", type: "hero" })).toBe("Hero");
    expect(nodeLabel(registry, { id: "b_x001", type: "container", props: { label: "Prices" } })).toBe("Prices");
    expect(nodeLabel(registry, { id: "b_x001", type: "mystery-box" })).toBe("Mystery box");
    expect(nodeLabel(registry, { id: "b_x001", type: "heading" }, (t) => (t === "heading" ? "Başlık" : undefined))).toBe("Başlık");
  });

  it("every block can be renamed (core text and unknown types too)", () => {
    const labelled = defineBlock({ type: "box", version: 1, title: "Box", category: "layout", schema: z.object({ label: z.string().optional() }) });
    const reg = createRegistry([labelled, heroBlock]);
    for (const type of ["box", "hero", "paragraph", "mystery-box"]) expect(canRename(reg, { id: "b_x001", type })).toBe(true);
  });

  it("slot names come from the definition", () => {
    expect(slotNames(registry, { id: "b_x001", type: "columns" })).toEqual(["items"]);
    expect(slotNames(registry, { id: "b_x001", type: "hero" })).toEqual([]);
  });

  it("checkPlacement dry-runs registry rules", () => {
    const doc = sampleDoc();
    expect(checkPlacement(doc, registry, { node: { id: "b_p0001", type: "text-section", v: 1, props: { body: "x" } } }, { parentId: "b_cols01", slot: "items" }).code).toBe("not_allowed");
    expect(checkPlacement(doc, registry, { id: "b_cols01" }, { parentId: "b_col001", slot: "items" }).code).toBe("cycle");
    expect(checkPlacement(doc, registry, { id: "b_text01" }, { parentId: "b_col002", slot: "items" }).ok).toBe(true);
    expect(checkPlacement(doc, registry, { node: { id: "b_p0002", type: "navbar", v: 1, props: { brand: "x" } } }, { region: "body" }).code).toBe("region_mismatch");
  });

  it("newNodeFor gives text blocks copy and columns two empty columns", () => {
    const h = newNodeFor(registry, "heading", { newId, text: { heading: "Hi", paragraph: "P", listItem: "L", quote: "Q" } });
    expect(h.content).toEqual([{ text: "Hi" }]);
    expect(h.props).toEqual({ level: 2 });
    const list = newNodeFor(registry, "list", { newId });
    expect(list.slots?.items?.[0]?.type).toBe("list-item");
    const cols = newNodeFor(registry, "columns", { newId });
    expect(cols.slots?.items?.map((c) => c.type)).toEqual(["column", "column"]);
    expect(new Set([cols.id, ...cols.slots!.items!.map((c) => c.id)]).size).toBe(3);
    const box = newNodeFor(registry, "container", { newId });
    expect(box.slots?.items).toEqual([]);
  });

  it("newNodeFor respects a max of one child", () => {
    const single = defineBlock({ type: "single", version: 1, title: "Single", category: "layout", schema: z.object({}), slots: { items: { allow: ["column"], max: 1 } } });
    const reg = createRegistry([single, columnBlock, columnsBlock, containerBlock]);
    expect(newNodeFor(reg, "single", { newId }).slots?.items).toHaveLength(1);
  });

  it("defaultInsertTarget: inside layout, after selection, ancestor fallback, region fallback", () => {
    const doc = sampleDoc();
    const text = { id: "b_p0003", type: "text-section", v: 1, props: { body: "x" } };
    expect(defaultInsertTarget(doc, registry, null, text)).toEqual({ container: { region: "body" } });
    expect(defaultInsertTarget(doc, registry, "b_col002", text)).toEqual({ container: { parentId: "b_col002", slot: "items" } });
    expect(defaultInsertTarget(doc, registry, "b_hero01", text)).toEqual({ container: { region: "body" }, index: 1 });
    // a header block selected: body blocks cannot follow it there → end of the body
    expect(defaultInsertTarget(doc, registry, "b_nav001", text)).toEqual({ container: { region: "body" } });
    // a column next to text inside a column (open slot) stays in that column
    const col = { id: "b_p0004", type: "column", v: 1, props: {}, slots: { items: [] } };
    expect(defaultInsertTarget(doc, registry, "b_text02", col)).toEqual({ container: { parentId: "b_col001", slot: "items" }, index: 1 });
    // header blocks go to the header region
    expect(defaultInsertTarget(doc, registry, null, { id: "b_p0005", type: "navbar" })).toEqual({ container: { region: "header" } });
  });

  it("navigation helpers", () => {
    const doc = sampleDoc();
    expect(walkOrder(doc)).toEqual(["b_hero01", "b_text01", "b_cols01", "b_col001", "b_text02", "b_col002", "b_nav001"]);
    expect(stepSelection(doc, null, 1)).toBe("b_hero01");
    expect(stepSelection(doc, null, -1)).toBe("b_nav001");
    expect(stepSelection(doc, "b_hero01", -1)).toBe("b_hero01");
    expect(parentOf(doc, "b_text02")).toBe("b_col001");
    expect(parentOf(doc, "b_hero01")).toBeNull();
    expect(lineage(doc, "b_text02").map((n) => n.id)).toEqual(["b_cols01", "b_col001", "b_text02"]);
    expect(selectionAfterRemove(doc, "b_text01")).toBe("b_cols01");
    expect(selectionAfterRemove(doc, "b_cols01")).toBe("b_text01");
    expect(selectionAfterRemove(doc, "b_text02")).toBe("b_col001");
  });
});
