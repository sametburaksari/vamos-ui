import { describe, expect, it, vi } from "vitest";
import type { VamosDoc } from "@vamos-ui/react/blocks/schema";
import { createSaveController } from "./save";

const doc = (n: number): VamosDoc => ({ version: 1, blocks: [{ id: `b_doc${String(n).padStart(3, "0")}`, type: "paragraph", content: [{ text: String(n) }] }] });

function fakeTimers() {
  let pending: { fn: () => void; ms: number } | null = null;
  return {
    timers: { setTimeout: (fn: () => void, ms: number) => (pending = { fn, ms }), clearTimeout: () => void (pending = null) },
    fire: () => {
      const p = pending;
      pending = null;
      p?.fn();
    },
    get pending() {
      return pending;
    },
  };
}

class Conflict extends Error {
  code = "conflict";
}

describe("save controller", () => {
  it("debounces autosave and records the new version", async () => {
    const t = fakeTimers();
    const saveDraft = vi.fn(async (_d: VamosDoc, o: { baseVersion: number }) => ({ version: o.baseVersion + 1 }));
    const onSaved = vi.fn();
    const c = createSaveController({ version: 3, saveDraft, onSaved, timers: t.timers, delayMs: 1000 });
    const d0 = doc(0);
    c.init(d0, 3);
    const d1 = doc(1);
    c.change(d1);
    expect(c.getState().status).toBe("dirty");
    expect(t.pending?.ms).toBe(1000);
    c.change(doc(2));
    t.fire();
    await vi.waitFor(() => expect(c.getState().status).toBe("saved"));
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(saveDraft.mock.calls[0]![1]).toEqual({ baseVersion: 3, autosave: true });
    expect(c.getState().version).toBe(4);
    expect(onSaved).toHaveBeenCalledWith(saveDraft.mock.calls[0]![0]);
    expect(c.hasUnsaved).toBe(false);
  });

  it("going back to the stored doc cancels the pending save", () => {
    const t = fakeTimers();
    const c = createSaveController({ version: 1, saveDraft: vi.fn(), timers: t.timers });
    const d0 = doc(0);
    c.init(d0, 1);
    c.change(doc(1));
    c.change(d0);
    expect(t.pending).toBeNull();
    expect(c.getState().status).toBe("clean");
  });

  it("manual save is not an autosave and chains after running saves", async () => {
    const t = fakeTimers();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const calls: { base: number; autosave: boolean }[] = [];
    const c = createSaveController({
      version: 1,
      timers: t.timers,
      saveDraft: async (_d, o) => {
        calls.push({ base: o.baseVersion, autosave: o.autosave });
        if (calls.length === 1) await gate;
        return { version: o.baseVersion + 1 };
      },
    });
    c.init(doc(0), 1);
    c.change(doc(1));
    const first = c.save();
    await vi.waitFor(() => expect(calls).toHaveLength(1)); // first request in flight
    c.change(doc(2));
    const second = c.save();
    release();
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(calls).toEqual([
      { base: 1, autosave: false },
      { base: 2, autosave: false },
    ]);
    expect(c.getState().version).toBe(3);
  });

  it("a conflict stops autosave until resolved; overwrite saves on the latest version", async () => {
    const t = fakeTimers();
    let fail = true;
    const saveDraft = vi.fn(async (_d: VamosDoc, o: { baseVersion: number }) => {
      if (fail) throw new Conflict("changed");
      return { version: o.baseVersion + 1 };
    });
    const c = createSaveController({ version: 1, saveDraft, timers: t.timers });
    c.init(doc(0), 1);
    c.change(doc(1));
    expect(await c.save()).toBe(false);
    expect(c.getState().status).toBe("conflict");
    c.change(doc(2));
    expect(t.pending).toBeNull();
    expect(c.getState().status).toBe("conflict");
    fail = false;
    expect(await c.overwrite(7)).toBe(true);
    expect(saveDraft.mock.calls.at(-1)![1]).toEqual({ baseVersion: 7, autosave: false });
    expect(c.getState()).toMatchObject({ status: "saved", version: 8 });
  });

  it("reloaded() resets to the server copy", () => {
    const c = createSaveController({ version: 1, saveDraft: vi.fn(), timers: fakeTimers().timers });
    c.init(doc(0), 1);
    c.change(doc(1));
    const theirs = doc(9);
    c.reloaded(theirs, 5);
    expect(c.getState()).toMatchObject({ status: "clean", version: 5 });
    expect(c.hasUnsaved).toBe(false);
  });

  it("other errors keep the doc dirty and report the code", async () => {
    const c = createSaveController({ version: 1, timers: fakeTimers().timers, saveDraft: async () => Promise.reject(Object.assign(new Error("boom"), { code: "internal" })) });
    c.init(doc(0), 1);
    c.change(doc(1));
    expect(await c.save()).toBe(false);
    expect(c.getState()).toMatchObject({ status: "error", error: { code: "internal", message: "boom" } });
    expect(c.hasUnsaved).toBe(true);
  });

  it("run() serializes versioned requests and adopts their version", async () => {
    const c = createSaveController({ version: 2, timers: fakeTimers().timers, saveDraft: async (_d, o) => ({ version: o.baseVersion + 1 }) });
    c.init(doc(0), 2);
    c.change(doc(1));
    const saved = c.flush();
    const published = c.run(async (v) => ({ version: v + 10, base: v }));
    await saved;
    expect(await published).toEqual({ version: 13, base: 3 });
    expect(c.getState().version).toBe(13);
    await expect(c.run(async () => Promise.reject(new Conflict("x")))).rejects.toThrow("x");
    expect(c.getState().status).toBe("conflict");
  });
});
