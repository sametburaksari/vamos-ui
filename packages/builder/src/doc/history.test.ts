import { describe, expect, it } from "vitest";
import { createHistory } from "./history";

describe("history", () => {
  it("undoes and redoes, clearing redo on a new push", () => {
    const h = createHistory(0);
    h.push(1);
    h.push(2);
    expect(h.undo()).toBe(1);
    expect(h.undo()).toBe(0);
    expect(h.undo()).toBe(0);
    expect(h.redo()).toBe(1);
    h.push(5);
    expect(h.getSnapshot()).toMatchObject({ present: 5, canRedo: false, canUndo: true });
  });

  it("coalesces rapid edits with the same key", () => {
    let t = 0;
    const h = createHistory("", { now: () => t, coalesceMs: 500 });
    for (const s of ["H", "He", "Hel", "Hell", "Hello"]) {
      t += 100;
      h.push(s, { coalesceKey: "b_1:props.title" });
    }
    expect(h.getSnapshot().undoCount).toBe(1);
    expect(h.undo()).toBe("");
    h.redo();
    t += 1000; // pause → new step
    h.push("Hello!", { coalesceKey: "b_1:props.title" });
    h.push("Hello!?", { coalesceKey: "b_1:props.lead" });
    expect(h.getSnapshot().undoCount).toBe(3);
    h.seal();
    h.push("x", { coalesceKey: "b_1:props.lead" });
    expect(h.getSnapshot().undoCount).toBe(4);
  });

  it("caps the stack and notifies subscribers with stable snapshots", () => {
    const h = createHistory(0, { limit: 200 });
    let calls = 0;
    const off = h.subscribe(() => calls++);
    for (let i = 1; i <= 250; i++) h.push(i);
    expect(h.getSnapshot().undoCount).toBe(200);
    expect(h.getSnapshot()).toBe(h.getSnapshot());
    expect(calls).toBe(250);
    off();
    h.push(999);
    expect(calls).toBe(250);
    h.reset(7);
    expect(h.getSnapshot()).toMatchObject({ present: 7, undoCount: 0, redoCount: 0 });
  });
});
