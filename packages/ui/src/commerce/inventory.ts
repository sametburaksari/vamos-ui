/**
 * Stock per SKU over a `DataStore`, safe under concurrent checkouts. React-free.
 *
 * Each SKU is one record `{ onHand, reserved, holds, lowStockAt?, allowBackorder? }`. A checkout
 * reserves its lines (a "hold" keyed by the order id inside the SKU record, written with
 * compare-and-set), the payment callback commits them (onHand and the hold go down together) and a
 * failed or abandoned payment releases them. Because the hold lives in the SKU record itself,
 * every step is idempotent and a crash half-way never leaves stock reserved that nobody can
 * release: `release(orderId)` removes exactly the holds that exist.
 *
 * ```ts
 * const inventory = createInventory(store);
 * await inventory.set("MUG-SAND", { onHand: 12, lowStockAt: 3 });
 * const r = await inventory.reserve([{ sku: "MUG-SAND", qty: 2 }], order.id, 15 * 60);
 * if (!r.ok) return json(409, { error: "out-of-stock", shortages: r.shortages });
 * // payment callback:
 * await inventory.commit(order.id);        // paid
 * await inventory.release(order.id);       // failed or cancelled
 * // cron, every few minutes:
 * await inventory.sweepExpired();
 * ```
 *
 * Collections: `stock` (key = SKU), `stock_reservations` (key = order id; state held → committed
 * or released, kept `keepDays` after that as the idempotency marker), `stock_moves` (key = `<encoded SKU>/<ISO time>_<random>`: per-SKU ledger, oldest
 * first; list with `reverse` for newest first). The ledger entry is written right after the stock
 * change it describes; a crash between the two can lose that one entry (the stock stays correct).
 *
 * Needs an atomic store (`store.atomic`): on Workers KV two buyers can take the last unit.
 * SKUs without a stock record are "untracked" and always available unless `untracked: "deny"`.
 */
import { isConflict, type DataStore } from "../data/types";
import { listAll, newId, updateRecord } from "../data/helpers";

export interface StockHold {
  qty: number;
  /** ISO time after which `sweepExpired` (or the next reservation on this SKU) drops it. */
  expiresAt: string;
}

export interface StockLevel {
  sku: string;
  /** Units on the shelf, including reserved ones. */
  onHand: number;
  /** Sum of `holds`. */
  reserved: number;
  /** Listed by `lowStock()` when available ≤ this. */
  lowStockAt?: number;
  /** Sell below zero (made to order, pre-orders). */
  allowBackorder?: boolean;
  /** Open reservations by order id. */
  holds: Record<string, StockHold>;
}

export interface StockLine {
  sku: string;
  qty: number;
}

export interface Reservation {
  orderId: string;
  /** held → committed (paid) or released (failed, cancelled, expired). */
  state: "held" | "committed" | "released";
  lines: StockLine[];
  /** SKUs a commit still has to take (crash recovery). */
  todo: string[];
  /** Committed without a live hold (payment arrived after the reservation expired). */
  late?: boolean;
  createdAt: string;
  expiresAt: string;
  doneAt?: string;
}

export interface StockMovement {
  sku: string;
  /** Change of `onHand`. */
  delta: number;
  /** "sale", "return", "restock", "count", "damage", "set" … free text for your own reasons. */
  reason: string;
  /** Order id, return id, supplier invoice … */
  ref?: string;
  by?: string;
  /** onHand after the change. */
  onHand: number;
  at: string;
}

export interface Shortage {
  sku: string;
  requested: number;
  available: number;
}

export type ReserveResult = { ok: true; reservation: Reservation } | { ok: false; shortages: Shortage[] };

export interface CommitResult {
  /** Lines taken off `onHand` now (empty when the order was already committed). */
  committed: StockLine[];
  /** True when some line had no hold any more (expired and swept) and was taken directly. */
  late: boolean;
  /** SKUs that went below zero without `allowBackorder` (a late commit after someone else bought the units). */
  oversold: string[];
}

export interface InventoryOptions {
  /** Clock (tests). */
  now?: () => Date;
  /** SKUs without a record: "allow" (default) = unlimited, "deny" = out of stock. */
  untracked?: "allow" | "deny";
  /** Compare-and-set retries per record under contention. Default 40. */
  retries?: number;
}

export const STOCK = "stock";
export const RESERVATIONS = "stock_reservations";
export const MOVES = "stock_moves";

/** Units that can be sold now: onHand − reserved (Infinity with backorders). */
export const availableOf = (level: Pick<StockLevel, "onHand" | "reserved" | "allowBackorder">) => (level.allowBackorder ? Infinity : level.onHand - level.reserved);

const sumHolds = (holds: Record<string, StockHold>) => Object.values(holds).reduce((s, h) => s + h.qty, 0);

/** Merges duplicate SKUs and checks quantities. */
export function mergeStockLines(lines: readonly StockLine[]): StockLine[] {
  const by = new Map<string, number>();
  for (const l of lines) {
    if (typeof l?.sku !== "string" || !l.sku) throw new TypeError("inventory: every line needs a sku");
    if (!Number.isInteger(l.qty) || l.qty < 1) throw new RangeError(`inventory: quantity for ${l.sku} must be a positive integer`);
    by.set(l.sku, (by.get(l.sku) ?? 0) + l.qty);
  }
  return [...by.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([sku, qty]) => ({ sku, qty }));
}

export function createInventory(store: DataStore, opts: InventoryOptions = {}) {
  const now = opts.now ?? (() => new Date());
  const retries = opts.retries ?? 40;
  const untracked = opts.untracked ?? "allow";

  // A per-instance counter keeps same-millisecond entries in write order (ties between server
  // instances in the same millisecond fall back to the random tail).
  let seq = 0;
  const moveKey = (sku: string, at: string) => `${encodeURIComponent(sku)}/${at}_${(seq++ % 1_679_616).toString(36).padStart(4, "0")}_${newId()}`;

  async function log(sku: string, delta: number, reason: string, onHand: number, extra: { ref?: string; by?: string } = {}) {
    const at = now().toISOString();
    const move: StockMovement = { sku, delta, reason, onHand, at, ...(extra.ref ? { ref: extra.ref } : {}), ...(extra.by ? { by: extra.by } : {}) };
    await store.put(MOVES, moveKey(sku, at), move);
  }

  async function releaseHold(sku: string, orderId: string): Promise<boolean> {
    let released = false;
    await updateRecord<StockLevel>(
      store,
      STOCK,
      sku,
      (cur) => {
        released = false;
        if (!cur?.holds?.[orderId]) return undefined;
        const holds = { ...cur.holds };
        delete holds[orderId];
        released = true;
        return { ...cur, holds, reserved: sumHolds(holds) };
      },
      { retries },
    );
    return released;
  }

  const api = {
    store,

    async get(sku: string): Promise<StockLevel | null> {
      return (await store.get<StockLevel>(STOCK, sku))?.value ?? null;
    },

    /** Units that can be sold now; Infinity for untracked SKUs (with `untracked: "allow"`) and backorders. */
    async available(sku: string): Promise<number> {
      const level = await api.get(sku);
      if (!level) return untracked === "allow" ? Infinity : 0;
      return availableOf(level);
    },

    /** Several SKUs at once (catalog pages). */
    async availability(skus: readonly string[]): Promise<Record<string, number>> {
      const out: Record<string, number> = {};
      await Promise.all([...new Set(skus)].map(async (s) => void (out[s] = await api.available(s))));
      return out;
    },

    /**
     * Creates or updates a SKU's settings. `onHand` here is an absolute count (a stock take) and is
     * logged as reason "set" with the difference; use `adjust` for deltas.
     */
    async set(sku: string, patch: { onHand?: number; lowStockAt?: number | null; allowBackorder?: boolean }, by?: string): Promise<StockLevel> {
      if (patch.onHand !== undefined && (!Number.isInteger(patch.onHand) || patch.onHand < 0)) throw new RangeError("inventory: onHand must be a whole number ≥ 0");
      let before = 0;
      const rec = await updateRecord<StockLevel>(
        store,
        STOCK,
        sku,
        (cur) => {
          before = cur?.onHand ?? 0;
          const next: StockLevel = cur ? { ...cur, holds: { ...cur.holds } } : { sku, onHand: 0, reserved: 0, holds: {} };
          if (patch.onHand !== undefined) next.onHand = patch.onHand;
          if (patch.lowStockAt === null) delete next.lowStockAt;
          else if (patch.lowStockAt !== undefined) next.lowStockAt = patch.lowStockAt;
          if (patch.allowBackorder !== undefined) next.allowBackorder = patch.allowBackorder;
          return next;
        },
        { retries },
      );
      const level = rec!.value;
      if (patch.onHand !== undefined && level.onHand !== before) await log(sku, level.onHand - before, "set", level.onHand, { by });
      return level;
    },

    /**
     * Changes onHand by `delta` and writes a ledger entry. Refuses to go below zero unless the SKU
     * allows backorders or `allowNegative` is set.
     */
    async adjust(sku: string, delta: number, reason: string, extra: { ref?: string; by?: string; allowNegative?: boolean } = {}): Promise<StockLevel> {
      if (!Number.isInteger(delta) || delta === 0) throw new RangeError("inventory: delta must be a non-zero whole number");
      if (!reason) throw new TypeError("inventory: adjust needs a reason");
      const rec = await updateRecord<StockLevel>(
        store,
        STOCK,
        sku,
        (cur) => {
          const base: StockLevel = cur ?? { sku, onHand: 0, reserved: 0, holds: {} };
          const onHand = base.onHand + delta;
          if (onHand < 0 && !base.allowBackorder && !extra.allowNegative) throw new RangeError(`inventory: ${sku} would go below zero (${onHand})`);
          return { ...base, holds: { ...base.holds }, onHand };
        },
        { retries },
      );
      const level = rec!.value;
      await log(sku, delta, reason, level.onHand, extra);
      return level;
    },

    /**
     * Holds stock for an order, all lines or none. Idempotent per order id: calling it again for an
     * order that already holds (or has bought) stock returns the existing reservation. A line that
     * cannot be held rolls back the lines held before it and the answer lists every shortage.
     */
    async reserve(lines: readonly StockLine[], orderId: string, ttlSeconds = 15 * 60): Promise<ReserveResult> {
      const merged = mergeStockLines(lines);
      const at = now();
      const reservation: Reservation = { orderId, state: "held", lines: merged, todo: [], createdAt: at.toISOString(), expiresAt: new Date(at.getTime() + ttlSeconds * 1000).toISOString() };
      const existing = await store.get<Reservation>(RESERVATIONS, orderId);
      if (existing && existing.value.state !== "released") return { ok: true, reservation: existing.value };
      try {
        await store.put(RESERVATIONS, orderId, reservation, { ifVersion: existing?.version ?? 0 });
      } catch (e) {
        if (!isConflict(e)) throw e;
        const now2 = (await store.get<Reservation>(RESERVATIONS, orderId))?.value;
        if (now2 && now2.state !== "released") return { ok: true, reservation: now2 };
        throw e;
      }

      const held: string[] = [];
      const shortages: Shortage[] = [];
      for (const line of merged) {
        let shortage: Shortage | null = null;
        let didHold = false;
        await updateRecord<StockLevel>(
          store,
          STOCK,
          line.sku,
          (cur) => {
            shortage = null;
            didHold = false;
            if (!cur) {
              if (untracked === "deny") shortage = { sku: line.sku, requested: line.qty, available: 0 };
              return undefined;
            }
            if (cur.holds?.[orderId]) return undefined;
            const free = availableOf(cur);
            if (free < line.qty) {
              shortage = { sku: line.sku, requested: line.qty, available: Math.max(0, free) };
              return undefined;
            }
            const holds = { ...cur.holds, [orderId]: { qty: line.qty, expiresAt: reservation.expiresAt } };
            didHold = true;
            return { ...cur, holds, reserved: sumHolds(holds) };
          },
          { retries },
        );
        if (shortage) shortages.push(shortage);
        else if (didHold) held.push(line.sku);
        // Keep checking the remaining lines so the buyer learns every shortage at once.
      }
      if (shortages.length) {
        for (const sku of held) await releaseHold(sku, orderId);
        await store.delete(RESERVATIONS, orderId).catch(() => undefined);
        return { ok: false, shortages };
      }
      return { ok: true, reservation };
    },

    /**
     * Takes the order's units off `onHand` (payment succeeded). Idempotent: a second call, or a call
     * after a crash half-way, only finishes what is left.
     *
     * When the reservation was released (expired and swept before the payment arrived) or never
     * made, pass `lines` and they are taken directly: the result says `late` and lists SKUs that
     * went below what is reserved for other buyers (oversold). The late path writes the stock and
     * then ticks the line off; a crash exactly between the two can take that line twice on retry.
     */
    async commit(orderId: string, lines?: readonly StockLine[], extra: { by?: string } = {}): Promise<CommitResult> {
      const result: CommitResult = { committed: [], late: false, oversold: [] };
      const at = now().toISOString();
      // Claim: held → committed (every line to do). Released/missing → committed late (with `lines`).
      let claimed: Reservation | null = null;
      await updateRecord<Reservation>(
        store,
        RESERVATIONS,
        orderId,
        (cur) => {
          claimed = null;
          if (cur?.state === "committed") {
            claimed = cur;
            return undefined;
          }
          if (cur?.state === "held") return (claimed = { ...cur, state: "committed", todo: cur.lines.map((l) => l.sku), doneAt: at });
          if (!lines?.length) return undefined;
          const merged = mergeStockLines(lines);
          return (claimed = { orderId, state: "committed", late: true, lines: merged, todo: merged.map((l) => l.sku), createdAt: cur?.createdAt ?? at, expiresAt: cur?.expiresAt ?? at, doneAt: at });
        },
        { retries },
      );
      const r = claimed as Reservation | null;
      if (!r) return result;
      for (const sku of r.todo) {
        const line = r.lines.find((l) => l.sku === sku);
        if (!line) continue;
        let taken = 0;
        let below = false;
        const rec = await updateRecord<StockLevel>(
          store,
          STOCK,
          sku,
          (cur) => {
            taken = 0;
            below = false;
            if (!cur) return undefined;
            const hold = cur.holds?.[orderId];
            if (hold) {
              const holds = { ...cur.holds };
              delete holds[orderId];
              taken = hold.qty;
              return { ...cur, holds, reserved: sumHolds(holds), onHand: cur.onHand - hold.qty };
            }
            if (!r.late) return undefined;
            taken = line.qty;
            below = cur.onHand - line.qty < cur.reserved && !cur.allowBackorder;
            return { ...cur, holds: { ...cur.holds }, onHand: cur.onHand - line.qty };
          },
          { retries },
        );
        if (taken > 0 && rec) {
          result.committed.push({ sku, qty: taken });
          if (r.late) result.late = true;
          if (below) result.oversold.push(sku);
          await log(sku, -taken, "sale", rec.value.onHand, { ref: orderId, by: extra.by });
        }
        await updateRecord<Reservation>(store, RESERVATIONS, orderId, (cur) => (cur ? { ...cur, todo: cur.todo.filter((s) => s !== sku) } : undefined), { retries });
      }
      return result;
    },

    /** Gives the order's held units back (payment failed, cancelled, expired). Returns the SKUs released; nothing once committed. */
    async release(orderId: string): Promise<string[]> {
      const at = now().toISOString();
      let target: Reservation | null = null;
      await updateRecord<Reservation>(
        store,
        RESERVATIONS,
        orderId,
        (cur) => {
          target = null;
          if (!cur || cur.state === "committed") return undefined;
          if (cur.state === "released") {
            target = cur;
            return undefined;
          }
          return (target = { ...cur, state: "released", todo: [], doneAt: at });
        },
        { retries },
      );
      const r = target as Reservation | null;
      if (!r) return [];
      const released: string[] = [];
      for (const line of r.lines) if (await releaseHold(line.sku, orderId)) released.push(line.sku);
      return released;
    },

    /**
     * Housekeeping for a cron (every few minutes): releases reservations whose time is up, finishes
     * commits interrupted half-way, and forgets finished reservations after `keepDays` (default 30;
     * they make a late duplicate payment notification harmless). Returns the order ids released.
     */
    async sweepExpired(at: Date = now(), o: { keepDays?: number } = {}): Promise<string[]> {
      const keepMs = (o.keepDays ?? 30) * 86_400_000;
      const all = await listAll<Reservation>(store, RESERVATIONS);
      const released: string[] = [];
      for (const { value: r, version } of all) {
        if (r.state === "held" && Date.parse(r.expiresAt) <= at.getTime()) {
          await api.release(r.orderId);
          released.push(r.orderId);
        } else if (r.state === "committed" && r.todo.length) {
          await api.commit(r.orderId);
        } else if (r.state !== "held" && !r.todo.length && Date.parse(r.doneAt ?? r.createdAt) + keepMs <= at.getTime()) {
          await store.delete(RESERVATIONS, r.orderId, { ifVersion: version }).catch(() => undefined);
        }
      }
      return released;
    },

    /** Reservations still holding stock (admin view). */
    async reservations(): Promise<Reservation[]> {
      return (await listAll<Reservation>(store, RESERVATIONS)).map((r) => r.value).filter((r) => r.state === "held");
    },

    async reservation(orderId: string): Promise<Reservation | null> {
      return (await store.get<Reservation>(RESERVATIONS, orderId))?.value ?? null;
    },

    /** Ledger of one SKU, newest first. */
    async movements(sku: string, o: { limit?: number; cursor?: string } = {}): Promise<{ items: StockMovement[]; cursor?: string }> {
      const page = await store.list<StockMovement>(MOVES, { prefix: `${encodeURIComponent(sku)}/`, reverse: true, limit: o.limit ?? 50, cursor: o.cursor });
      return { items: page.items.map((i) => i.value), ...(page.cursor ? { cursor: page.cursor } : {}) };
    },

    /** Every tracked SKU. */
    async list(): Promise<StockLevel[]> {
      return (await listAll<StockLevel>(store, STOCK)).map((r) => r.value);
    },

    /** SKUs at or under their `lowStockAt` (available units), lowest first. */
    async lowStock(): Promise<(StockLevel & { available: number })[]> {
      const all = await api.list();
      return all
        .filter((l) => l.lowStockAt !== undefined && !l.allowBackorder && availableOf(l) <= l.lowStockAt)
        .map((l) => ({ ...l, available: availableOf(l) }))
        .sort((a, b) => a.available - b.available || (a.sku < b.sku ? -1 : 1));
    },
  };
  return api;
}

export type Inventory = ReturnType<typeof createInventory>;
