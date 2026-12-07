import { describe, expect, it } from "vitest";
import { sampleDoc, testRegistry as registry } from "../../../test-fixtures";
import { findNode } from "../../../doc/ops";
import { createEditorStore } from "./store";
import { newNodeFor } from "./blocks";

let n = 0;
const newId = () => `b_new${String(++n).padStart(3, "0")}`;
const make = () => {
  let t = 0;
  return createEditorStore({ doc: sampleDoc(), registry, contentLocale: "en", newId, now: () => (t += 5000) });
};

describe("editor store", () => {
  it("selects, ignores unknown ids, clears selection when the node disappears", () => {
    const s = make();
    s.select("b_text01");
    expect(s.getState().selectedId).toBe("b_text01");
    s.select("nope_123");
    expect(s.getState().selectedId).toBeNull();
    s.select("b_text01");
    s.remove("b_text01");
    // next sibling gets the selection
    expect(s.getState().selectedId).toBe("b_cols01");
    s.undo();
    expect(findNode(s.getState().doc, "b_text01")).not.toBeNull();
  });

  it("inserts after the selection by default and selects the new block", () => {
    const s = make();
    s.select("b_hero01");
    const node = newNodeFor(registry, "text-section", { newId });
    expect(s.insert(node).ok).toBe(true);
    const loc = findNode(s.getState().doc, node.id)!;
    expect(loc.index).toBe(1);
    expect(s.getState().selectedId).toBe(node.id);
    expect(s.getState().dirty).toBe(true);
    expect(s.getState().canUndo).toBe(true);
  });

  it("inserts inside a selected layout block", () => {
    const s = make();
    s.select("b_col002");
    const node = newNodeFor(registry, "text-section", { newId });
    s.insert(node);
    expect(findNode(s.getState().doc, node.id)!.container).toEqual({ parentId: "b_col002", slot: "items" });
  });

  it("uses and then clears the canvas insert target", () => {
    const s = make();
    s.setInsertTarget({ container: { region: "body" }, index: 0 });
    expect(s.getState().leftTab).toBe("widgets");
    const node = newNodeFor(registry, "text-section", { newId });
    s.insert(node);
    expect(s.getState().doc.blocks[0]!.id).toBe(node.id);
    expect(s.getState().insertTarget).toBeNull();
  });

  it("reports placement errors instead of throwing", () => {
    const s = make();
    const r = s.insert(newNodeFor(registry, "text-section", { newId }), { container: { parentId: "b_cols01", slot: "items" } });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe("not_allowed");
    expect(s.getState().error?.code).toBe("not_allowed");
    s.clearError();
    expect(s.getState().error).toBeNull();
  });

  it("duplicates and selects the copy", () => {
    const s = make();
    s.duplicate("b_hero01");
    const copy = s.getState().selectedId!;
    expect(copy).not.toBe("b_hero01");
    expect(findNode(s.getState().doc, copy)!.index).toBe(1);
  });

  it("moves, nudges, wraps and unwraps", () => {
    const s = make();
    s.move("b_text01", { parentId: "b_col002", slot: "items" }, 0);
    expect(findNode(s.getState().doc, "b_text01")!.container).toEqual({ parentId: "b_col002", slot: "items" });
    s.nudge("b_cols01", -1);
    expect(s.getState().doc.blocks.map((b) => b.id)).toEqual(["b_cols01", "b_hero01"]);
    expect(s.nudge("b_cols01", -1).ok).toBe(false);
    s.wrap("b_hero01");
    const wrapper = s.getState().selectedId!;
    expect(findNode(s.getState().doc, "b_hero01")!.container).toEqual({ parentId: wrapper, slot: "items" });
    s.unwrap(wrapper);
    expect(s.getState().selectedId).toBe("b_hero01");
    expect(findNode(s.getState().doc, wrapper)).toBeNull();
  });

  it("coalesces typing into one undo step per field group", () => {
    let t = 0;
    const s = createEditorStore({ doc: sampleDoc(), registry, contentLocale: "en", now: () => (t += 100) });
    s.setProps("b_text01", { body: "W" });
    s.setProps("b_text01", { body: "We" });
    s.setProps("b_text01", { body: "We c" });
    expect(findNode(s.getState().doc, "b_text01")!.node.props).toEqual({ body: "We c" });
    s.undo();
    expect(findNode(s.getState().doc, "b_text01")!.node.props).toEqual({ body: "We open at seven." });
  });

  it("tracks dirty against the saved doc, including undo back to it", () => {
    const s = make();
    const start = s.getState().doc;
    s.setHidden("b_hero01", true);
    expect(s.getState().dirty).toBe(true);
    s.undo();
    expect(s.getState().doc).toBe(start);
    expect(s.getState().dirty).toBe(false);
    s.setHidden("b_hero01", true);
    s.markSaved(s.getState().doc);
    expect(s.getState().dirty).toBe(false);
  });

  it("sets theme, anchor, schedule and SEO through validated ops", () => {
    const s = make();
    expect(s.setTheme("b_hero01", { surface: "accent" }).ok).toBe(true);
    expect(findNode(s.getState().doc, "b_hero01")!.node.theme).toEqual({ surface: "accent" });
    expect(s.setTheme("b_nav001", { surface: "accent" }).ok).toBe(false); // navbar: theme unsupported
    expect(s.setAnchor("b_hero01", "Bad Anchor").ok).toBe(false);
    expect(s.setAnchor("b_hero01", "top").ok).toBe(true);
    expect(s.setSchedule("b_hero01", { from: "2027-01-02T00:00:00Z", until: "2027-01-01T00:00:00Z" }).ok).toBe(false);
    s.setSeo({ title: "Bakery" });
    expect(s.getState().doc.seo).toEqual({ title: "Bakery" });
    s.setSeo({});
    expect(s.getState().doc.seo).toBeUndefined();
  });

  it("keyboard navigation walks the doc and Esc goes to the parent", () => {
    const s = make();
    s.selectStep(1);
    expect(s.getState().selectedId).toBe("b_hero01"); // body first, then header/footer/overlay
    s.select("b_text02");
    s.selectParent();
    expect(s.getState().selectedId).toBe("b_col001");
    s.selectStep(-1);
    expect(s.getState().selectedId).toBe("b_cols01");
  });

  it("zoom steps and reset", () => {
    const s = make();
    s.zoomStep(1, 1);
    expect(s.getState().zoom).toBe(1.1);
    s.zoomStep(-1, 0.5);
    expect(s.getState().zoom).toBe(1.1); // no smaller step
    s.setZoom("fit");
    expect(s.getState().zoom).toBe("fit");
  });

  it("reset replaces the doc, clears history and keeps a valid selection", () => {
    const s = make();
    s.select("b_hero01");
    s.setHidden("b_hero01", true);
    s.reset({ version: 1, blocks: [] });
    expect(s.getState().canUndo).toBe(false);
    expect(s.getState().selectedId).toBeNull();
    expect(s.getState().dirty).toBe(false);
  });

  it("notifies subscribers and returns a stable snapshot between changes", () => {
    const s = make();
    let calls = 0;
    const off = s.subscribe(() => calls++);
    const a = s.getState();
    expect(s.getState()).toBe(a);
    s.hover("b_hero01");
    expect(calls).toBe(1);
    expect(s.getState()).not.toBe(a);
    s.hover("b_hero01"); // same value: no emit
    expect(calls).toBe(1);
    off();
  });
});
