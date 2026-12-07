// Undo/redo for any immutable value (a VamosDoc in the builder). Framework-free, but shaped for
// React: `subscribe` + `getSnapshot` plug straight into `useSyncExternalStore`.

export interface HistorySnapshot<T> {
  present: T;
  canUndo: boolean;
  canRedo: boolean;
  /** Entries available to undo / redo. */
  undoCount: number;
  redoCount: number;
}

export interface PushOptions {
  /**
   * Edits with the same key within `coalesceMs` of each other merge into one undo step
   * (typing in one field: `"${nodeId}:props.title"`). Omit for a separate step.
   */
  coalesceKey?: string;
}

export interface HistoryOptions {
  /** Max undo steps kept. Default 200. */
  limit?: number;
  /** Window for coalescing rapid edits. Default 1000 ms. */
  coalesceMs?: number;
  /** Clock (tests). */
  now?: () => number;
}

export interface History<T> {
  getSnapshot(): HistorySnapshot<T>;
  subscribe(listener: () => void): () => void;
  readonly present: T;
  /** Records a new present value. No-op when `next` is the same reference. */
  push(next: T, opts?: PushOptions): void;
  undo(): T;
  redo(): T;
  /** Replaces everything (after load or save-as). */
  reset(value: T): void;
  /** Ends the current coalescing group (blur of a field). */
  seal(): void;
}

export function createHistory<T>(initial: T, opts: HistoryOptions = {}): History<T> {
  const limit = Math.max(1, opts.limit ?? 200);
  const coalesceMs = opts.coalesceMs ?? 1000;
  const now = opts.now ?? (() => Date.now());
  let past: T[] = [];
  let future: T[] = [];
  let present = initial;
  let lastKey: string | undefined;
  let lastAt = 0;
  const listeners = new Set<() => void>();
  let snapshot: HistorySnapshot<T> | undefined;

  const emit = () => {
    snapshot = undefined;
    for (const l of [...listeners]) l();
  };

  const api: History<T> = {
    getSnapshot() {
      return (snapshot ??= { present, canUndo: past.length > 0, canRedo: future.length > 0, undoCount: past.length, redoCount: future.length });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get present() {
      return present;
    },
    push(next, o = {}) {
      if (Object.is(next, present)) return;
      const t = now();
      const coalesce = o.coalesceKey !== undefined && o.coalesceKey === lastKey && t - lastAt <= coalesceMs && past.length > 0;
      if (!coalesce) {
        past.push(present);
        if (past.length > limit) past = past.slice(past.length - limit);
      }
      present = next;
      future = [];
      lastKey = o.coalesceKey;
      lastAt = t;
      emit();
    },
    undo() {
      const prev = past.pop();
      if (prev === undefined) return present;
      future.push(present);
      present = prev;
      lastKey = undefined;
      emit();
      return present;
    },
    redo() {
      const next = future.pop();
      if (next === undefined) return present;
      past.push(present);
      present = next;
      lastKey = undefined;
      emit();
      return present;
    },
    reset(value) {
      past = [];
      future = [];
      present = value;
      lastKey = undefined;
      emit();
    },
    seal() {
      lastKey = undefined;
    },
  };
  return api;
}
