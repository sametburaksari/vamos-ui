import { describe, expect, it } from "vitest";
import { sampleDoc, testRegistry as registry } from "../../../test-fixtures";
import { resolveDrop, unionRect, type HitBox } from "./drop";

const box = (id: string, y: number, h = 100, axis: "x" | "y" = "y", x = 0, w = 800): HitBox => ({ id, rect: { x, y, width: w, height: h }, axis });
const text = { kind: "new" as const, node: { id: "b_new001", type: "text-section", v: 1, props: { body: "x" } } };

describe("unionRect", () => {
  it("unions real rects and ignores empty ones", () => {
    expect(unionRect([])).toBeNull();
    expect(unionRect([{ x: 0, y: 0, width: 0, height: 0 }])).toBeNull();
    expect(unionRect([{ x: 10, y: 10, width: 10, height: 10 }, { x: 0, y: 30, width: 5, height: 5 }, { x: 0, y: 0, width: 0, height: 0 }])).toEqual({ x: 0, y: 10, width: 20, height: 25 });
  });
});

describe("resolveDrop", () => {
  const doc = sampleDoc();

  it("drops before or after a top-level block by the vertical midpoint", () => {
    const before = resolveDrop(doc, registry, text, { x: 10, y: 120 }, [box("b_text01", 100)]);
    expect(before).toMatchObject({ container: { region: "body" }, index: 1, indicator: { kind: "line-y", y: 99 } });
    const after = resolveDrop(doc, registry, text, { x: 10, y: 180 }, [box("b_text01", 100)]);
    expect(after).toMatchObject({ index: 2, indicator: { y: 199 } });
  });

  it("uses the horizontal midpoint for row layouts", () => {
    const r = resolveDrop(doc, registry, { kind: "move", id: "b_col002" }, { x: 50, y: 10 }, [box("b_col001", 0, 100, "x", 0, 400)]);
    expect(r).toMatchObject({ container: { parentId: "b_cols01", slot: "items" }, index: 0, indicator: { kind: "line-x", x: -1 } });
  });

  it("falls back to an ancestor when the innermost container refuses the block", () => {
    // text dropped on a column: columns only take columns → lands after the columns block
    const r = resolveDrop(doc, registry, text, { x: 10, y: 190 }, [box("b_col001", 100, 100, "x", 0, 400), box("b_cols01", 100)]);
    expect(r).toMatchObject({ container: { region: "body" }, index: 3, indicator: { kind: "line-y" } });
  });

  it("drops into an empty slot", () => {
    const r = resolveDrop(doc, registry, text, { x: 500, y: 150 }, [box("b_col002", 100, 100, "x", 400, 400)], { parentId: "b_col002", slot: "items", rect: { x: 410, y: 110, width: 380, height: 80 } });
    expect(r).toMatchObject({ container: { parentId: "b_col002", slot: "items" }, index: 0, indicator: { kind: "box" } });
  });

  it("adjusts the index when moving down inside the same list and skips no-op drops", () => {
    const down = resolveDrop(doc, registry, { kind: "move", id: "b_hero01" }, { x: 10, y: 190 }, [box("b_text01", 100)]);
    expect(down).toMatchObject({ container: { region: "body" }, index: 1 });
    const noop = resolveDrop(doc, registry, { kind: "move", id: "b_hero01" }, { x: 10, y: 110 }, [box("b_text01", 100)]);
    expect(noop).toBeNull();
  });

  it("never drops a block relative to itself or into its own subtree", () => {
    const r = resolveDrop(doc, registry, { kind: "move", id: "b_cols01" }, { x: 10, y: 150 }, [box("b_text02", 100), box("b_col001", 100), box("b_cols01", 100)]);
    expect(r).toBeNull();
  });

  it("returns null when nothing accepts the block", () => {
    const nav = { kind: "new" as const, node: { id: "b_new003", type: "navbar", v: 1, props: { brand: "x" } } };
    expect(resolveDrop(doc, registry, nav, { x: 10, y: 150 }, [box("b_text01", 100)])).toBeNull();
  });
});
