// Save controller: debounced autosave, manual save, and a serial queue for every request that
// reads or bumps the page's record `version` (draft, meta, publish, schedule), so optimistic
// concurrency (`baseVersion`) never races with itself. A version mismatch stops autosave and
// surfaces a conflict the UI resolves (reload theirs, or keep mine and overwrite).

import type { VamosDoc } from "@vamos-ui/react/blocks/schema";

export type SaveStatus = "clean" | "dirty" | "saving" | "saved" | "error" | "conflict";

export interface SaveState {
  status: SaveStatus;
  /** Record version the next write is based on. */
  version: number;
  /** ISO time of the last successful draft save. */
  savedAt: string | null;
  error: { code: string; message: string } | null;
}

export interface SaveControllerOptions {
  version: number;
  /** Writes the draft; resolves with the new record version. */
  saveDraft: (doc: VamosDoc, o: { baseVersion: number; autosave: boolean }) => Promise<{ version: number; updatedAt?: string }>;
  /** Called with the doc that is now stored (the editor marks it clean). */
  onSaved?: (doc: VamosDoc) => void;
  /** Autosave delay after the last change. Default 2500 ms; 0 disables autosave. */
  delayMs?: number;
  timers?: { setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (h: unknown) => void };
  now?: () => Date;
}

const errorCode = (e: unknown): string => (e && typeof e === "object" && "code" in e && typeof (e as { code: unknown }).code === "string" ? (e as { code: string }).code : "internal");
const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export type SaveController = ReturnType<typeof createSaveController>;

export function createSaveController(opts: SaveControllerOptions) {
  const timers = opts.timers ?? { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  const delay = opts.delayMs ?? 2500;
  const now = opts.now ?? (() => new Date());
  let state: SaveState = { status: "clean", version: opts.version, savedAt: null, error: null };
  const listeners = new Set<() => void>();
  let latest: VamosDoc | null = null;
  let stored: VamosDoc | null = null;
  let timer: unknown = null;
  let queue: Promise<unknown> = Promise.resolve();
  let disposed = false;

  const set = (patch: Partial<SaveState>) => {
    state = { ...state, ...patch };
    for (const l of [...listeners]) l();
  };
  const clearTimer = () => {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
  };

  /** Runs `task` after every queued one; `task` gets the current version. */
  function enqueue<T>(task: (version: number) => Promise<T>): Promise<T> {
    const run = queue.then(() => task(state.version));
    queue = run.catch(() => undefined);
    return run;
  }

  const fail = (e: unknown) => {
    const code = errorCode(e);
    set({ status: code === "conflict" ? "conflict" : "error", error: { code, message: errorMessage(e) } });
  };

  async function saveNow(autosave: boolean): Promise<boolean> {
    clearTimer();
    if (state.status === "conflict") return false;
    return enqueue(async (version) => {
      const doc = latest;
      if (!doc || doc === stored) {
        if (state.status === "dirty") set({ status: "saved" });
        return true;
      }
      set({ status: "saving", error: null });
      try {
        const r = await opts.saveDraft(doc, { baseVersion: version, autosave });
        stored = doc;
        set({ version: r.version, savedAt: r.updatedAt ?? now().toISOString(), status: latest === doc ? "saved" : "dirty" });
        opts.onSaved?.(doc);
        if (latest !== doc) schedule();
        return true;
      } catch (e) {
        fail(e);
        return false;
      }
    });
  }

  function schedule() {
    clearTimer();
    if (disposed || delay <= 0 || state.status === "conflict") return;
    timer = timers.setTimeout(() => {
      timer = null;
      void saveNow(true);
    }, delay);
  }

  return {
    getState: () => state,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    /** Starting point (the loaded draft). */
    init(doc: VamosDoc, version: number) {
      latest = stored = doc;
      clearTimer();
      set({ status: "clean", version, error: null });
    },
    /** The editor's doc changed. */
    change(doc: VamosDoc) {
      latest = doc;
      if (state.status === "conflict") return;
      if (doc === stored) {
        clearTimer();
        if (state.status === "dirty") set({ status: state.savedAt ? "saved" : "clean" });
        return;
      }
      if (state.status !== "saving") set({ status: "dirty", error: state.status === "error" ? state.error : null });
      schedule();
    },
    /** Manual save (button, ⌘S). Resolves false on failure. */
    save: () => saveNow(false),
    /** Saves pending changes first (publish, leave). */
    flush: () => (latest && latest !== stored ? saveNow(false) : enqueue(async () => true)),
    /** Runs a versioned request in order (meta, publish…); the result's `version` becomes current. */
    run<T extends { version: number }>(task: (version: number) => Promise<T>): Promise<T> {
      return enqueue(async (version) => {
        try {
          const r = await task(version);
          set({ version: r.version, ...(state.status === "error" ? { status: latest === stored ? "saved" : "dirty", error: null } : {}) });
          return r;
        } catch (e) {
          if (errorCode(e) === "conflict") fail(e);
          throw e;
        }
      });
    },
    /** After a conflict: keep the local doc and write it over the latest server version. */
    overwrite(version: number) {
      set({ status: "dirty", version, error: null });
      stored = null;
      return saveNow(false);
    },
    /** After a conflict: the editor reloaded the server copy. */
    reloaded(doc: VamosDoc, version: number) {
      latest = stored = doc;
      clearTimer();
      set({ status: "clean", version, error: null });
    },
    get hasUnsaved() {
      return !!latest && latest !== stored;
    },
    dispose() {
      disposed = true;
      clearTimer();
      listeners.clear();
    },
  };
}
