import { describe, expect, it } from "vitest";
import { createRegistry, defineBlock, z } from "@vamos-ui/react/blocks/schema";
import { sampleDoc, testRegistry as registry, heroBlock } from "../../../test-fixtures";
import { buildNavTree, checkTreeMove, containerForTreeParent, regionNodeId, slotNodeId } from "./tree";

const labels = { region: (r: string) => `R:${r}`, slot: (_p: unknown, s: string, l?: string) => l ?? s };

describe("navigator tree", () => {
  it("lists body and page-own regions; single-slot children inline", () => {
    const tree = buildNavTree(sampleDoc(), registry, labels);
    expect(tree.map((n) => n.id)).toEqual(["region:body", "region:header"]);
    const body = tree[0]!;
    expect(body.children!.map((c) => c.id)).toEqual(["b_hero01", "b_text01", "b_cols01"]);
    expect(body.children![0]!.children).toBeUndefined();
    const cols = body.children![2]!;
    expect(cols.children!.map((c) => c.id)).toEqual(["b_col001", "b_col002"]);
    expect(cols.children![0]!.children!.map((c) => c.label)).toEqual(["Text"]);
  });

  it("multi-slot blocks get slot rows; hidden/scheduled flags carry over", () => {
    const two = defineBlock({ type: "split", version: 1, title: "Split", category: "layout", schema: z.object({}), slots: { start: { label: "Start" }, end: { label: "End" } } });
    const reg = createRegistry([two, heroBlock]);
    const doc = { version: 1 as const, blocks: [{ id: "b_sp0001", type: "split", props: {}, hidden: true, slots: { start: [{ id: "b_h00001", type: "hero", schedule: { from: "2027-01-01T00:00:00Z" } }], end: [] } }] };
    const [body] = buildNavTree(doc, reg, labels);
    const split = body!.children![0]!;
    expect(split.hidden).toBe(true);
    expect(split.children!.map((c) => [c.id, c.label])).toEqual([
      [slotNodeId("b_sp0001", "start"), "Start"],
      [slotNodeId("b_sp0001", "end"), "End"],
    ]);
    expect(split.children![0]!.children![0]!.scheduled).toBe(true);
  });

  it("maps tree parents back to doc containers", () => {
    const doc = sampleDoc();
    expect(containerForTreeParent(doc, registry, null)).toBeNull();
    expect(containerForTreeParent(doc, registry, regionNodeId("body"))).toEqual({ region: "body" });
    expect(containerForTreeParent(doc, registry, slotNodeId("b_x:y", "end"))).toEqual({ parentId: "b_x:y", slot: "end" });
    expect(containerForTreeParent(doc, registry, "b_col002")).toEqual({ parentId: "b_col002", slot: "items" });
  });

  it("checks tree moves with registry rules", () => {
    const doc = sampleDoc();
    expect(checkTreeMove(doc, registry, "b_text01", "b_col002", 0, "top")).toBe(true);
    expect(checkTreeMove(doc, registry, "b_text01", null, 0, "top")).toBe("top");
    expect(checkTreeMove(doc, registry, "region:body", null, 0, "top")).toBe("top");
    expect(checkTreeMove(doc, registry, "b_text01", "b_cols01", 0, "top")).toMatch(/not allowed/);
    expect(checkTreeMove(doc, registry, "b_text01", "b_hero01", 0, "top")).toMatch(/does not take child blocks/);
  });
});
