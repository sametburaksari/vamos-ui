/**
 * Returns (RMA) and refund amounts over a `DataStore`. React-free.
 *
 * A buyer asks to return lines of a delivered order (order number + email, the same check as the
 * tracking page) within the withdrawal window: 14 days from delivery by default, the period of the
 * Turkish distance-contracts regulation (Mesafeli Sözleşmeler Yönetmeliği); configurable. The
 * merchant approves or rejects, marks the parcel received (stock goes back up when `inventory` is
 * given) and, once the payment provider confirmed the money went back, marks it refunded (the
 * order's refunds and status follow).
 *
 * ```ts
 * const returns = createReturnRepo(store, { orders, inventory });
 * const r = await returns.request({ orderNumber, email, lines: [{ lineIndex: 0, qty: 1 }], reason: "size" });
 * if (!r.ok) return json(422, { error: r.code });
 * await returns.approve(r.ret.id, { by: "admin@example.com" });   // refundAmount fixed here
 * await returns.receive(r.ret.id, { by: "admin@example.com" });   // restocks
 * const refund = await iyzico.refundV2({ paymentId, price: toDecimal(r.ret.refundAmount!) });
 * await returns.markRefunded(r.ret.id, { ref: refund.raw.refundHostReference as string });
 * ```
 *
 * Refund amounts are what each line was charged (line total minus its share of the order
 * discount), split per unit in integer minor units so that returning every unit, in any number of
 * returns, adds up to exactly the line's charge (`unitShareRefund`). Shipping is refunded per
 * `shippingRefund`: "full" (default) when the order is fully returned, "always" with the first
 * return, "never". A cash-on-delivery fee is never refunded.
 *
 * Keys: `returns` (key = time-sortable return id; list with `reverse` for newest first) and
 * `returns_by_order` (`<order number>|<return id>`).
 */
import type { DataStore } from "../data/types";
import { listAll, newId, updateRecord } from "../data/helpers";
import { safeEqual } from "../payments/crypto";
import type { Quote } from "./pricing";
import type { Inventory } from "./inventory";
import { canTransition, type OrderRepo, type StoredOrder } from "./orders";

export type ReturnStatus = "requested" | "approved" | "rejected" | "received" | "refunded";

export interface ReturnLine {
  /** Index in the order's `quote.lines`. */
  lineIndex: number;
  qty: number;
  name: string;
  sku?: string;
}

export interface ReturnRequest {
  id: string;
  orderId: string;
  status: ReturnStatus;
  lines: ReturnLine[];
  reason: string;
  note?: string;
  /** Minor units, fixed when approved (recomputed on receive if the lines changed). */
  refundAmount?: number;
  /** Shipping included in `refundAmount`. */
  shippingRefund?: number;
  restocked?: boolean;
  refundRef?: string;
  createdAt: string;
  updatedAt: string;
  history: { at: string; status: ReturnStatus; by?: string; message?: string }[];
}

export type ReturnErrorCode = "not-found" | "not-delivered" | "window-closed" | "bad-lines" | "nothing-left";

export interface ReturnRepoOptions {
  orders: OrderRepo;
  /** Restocks received lines that have a SKU. */
  inventory?: Inventory;
  /** Withdrawal window in days from delivery. Default 14. */
  windowDays?: number;
  /** Accept requests for orders not marked delivered yet (window then runs from `shippedAt`). Default false. */
  allowBeforeDelivery?: boolean;
  shippingRefund?: "full" | "always" | "never";
  now?: () => Date;
  /** After every status change (emails). Errors are logged, not thrown. */
  onEvent?: (ret: ReturnRequest, order: StoredOrder) => Promise<void> | void;
  log?: (message: string, detail?: unknown) => void;
}

export const RETURNS = "returns";
export const RETURNS_BY_ORDER = "returns_by_order";

/**
 * Splits `discount` over `totals` in proportion, in whole minor units: floor shares, then the
 * remaining units go one each to the largest fractional remainders (ties: lower index first).
 * Deterministic and exact: the shares always add up to `discount`.
 */
export function allocateDiscount(totals: readonly number[], discount: number): number[] {
  const base = totals.reduce((s, t) => s + t, 0);
  if (!discount || base <= 0) return totals.map(() => 0);
  const B = BigInt(base);
  const shares = totals.map((t) => (BigInt(discount) * BigInt(t)) / B);
  const rems = totals.map((t, i) => ({ i, r: (BigInt(discount) * BigInt(t)) % B }));
  let rest = discount - shares.reduce((s, x) => s + Number(x), 0);
  rems.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (let k = 0; rest > 0; k = (k + 1) % rems.length, rest--) shares[rems[k]!.i]! += 1n;
  return shares.map(Number);
}

/** What each quote line was charged: total − its discount share (re-allocated when an older quote lacks shares). */
export function chargedPerLine(quote: Pick<Quote, "lines" | "discount">): number[] {
  const lineDiscounts = quote.lines.map((l) => l.discount ?? 0);
  const have = lineDiscounts.reduce((s, d) => s + d, 0);
  const shares = (quote.discount ?? 0) > 0 && have !== quote.discount ? allocateDiscount(quote.lines.map((l) => l.total), quote.discount) : lineDiscounts;
  return quote.lines.map((l, i) => l.total - shares[i]!);
}

/**
 * Refund for `qty` more units of a line charged `charged` for `lineQty` units, when `already` were
 * refunded before. Cumulative flooring: the sum over all returns equals `charged` exactly.
 */
export const unitShareRefund = (charged: number, lineQty: number, already: number, qty: number) => Math.floor((charged * (already + qty)) / lineQty) - Math.floor((charged * already) / lineQty);

/**
 * The refund for returning `lines` of an order: goods (per `unitShareRefund`) plus shipping per
 * the rule. `previous` = lines of earlier non-rejected returns; `shippingDone` = shipping already
 * refunded.
 */
export function refundForReturn(
  quote: Quote,
  lines: readonly Pick<ReturnLine, "lineIndex" | "qty">[],
  o: { previous?: readonly Pick<ReturnLine, "lineIndex" | "qty">[]; shippingRule?: "full" | "always" | "never"; shippingDone?: boolean } = {},
): { goods: number; shipping: number; total: number } {
  const charged = chargedPerLine(quote);
  const before = new Map<number, number>();
  for (const l of o.previous ?? []) before.set(l.lineIndex, (before.get(l.lineIndex) ?? 0) + l.qty);
  let goods = 0;
  const after = new Map(before);
  for (const l of lines) {
    const q = quote.lines[l.lineIndex];
    if (!q) throw new RangeError(`returns: no line ${l.lineIndex}`);
    const already = after.get(l.lineIndex) ?? 0;
    goods += unitShareRefund(charged[l.lineIndex]!, q.qty, already, l.qty);
    after.set(l.lineIndex, already + l.qty);
  }
  const shippingPaid = Math.max(0, quote.shipping - (quote.codFee ?? 0));
  const all = quote.lines.every((q, i) => (after.get(i) ?? 0) >= q.qty);
  const rule = o.shippingRule ?? "full";
  const shipping = o.shippingDone || shippingPaid === 0 ? 0 : rule === "always" || (rule === "full" && all) ? shippingPaid : 0;
  return { goods, shipping, total: goods + shipping };
}

export function createReturnRepo(store: DataStore, opts: ReturnRepoOptions) {
  const now = opts.now ?? (() => new Date());
  const windowDays = opts.windowDays ?? 14;
  const rule = opts.shippingRefund ?? "full";
  const log = opts.log ?? ((m: string, d?: unknown) => console.error(`[returns] ${m}`, d ?? ""));
  const { orders } = opts;

  async function emit(ret: ReturnRequest) {
    if (!opts.onEvent) return;
    const order = await orders.get(ret.orderId);
    if (!order) return;
    try {
      await opts.onEvent(ret, order);
    } catch (e) {
      log("onEvent failed", (e as Error).message);
    }
  }

  async function forOrder(orderId: string): Promise<ReturnRequest[]> {
    const idx = await listAll<{ id: string }>(store, RETURNS_BY_ORDER, { prefix: `${orderId}|` });
    const out: ReturnRequest[] = [];
    for (const r of idx) {
      const ret = (await store.get<ReturnRequest>(RETURNS, r.value.id))?.value;
      if (ret) out.push(ret);
    }
    return out;
  }

  const open = (r: ReturnRequest) => r.status !== "rejected";

  async function move(id: string, to: ReturnStatus, from: ReturnStatus[], extra: { by?: string; message?: string } = {}, patch?: (r: ReturnRequest) => void): Promise<ReturnRequest> {
    const at = now().toISOString();
    const rec = await updateRecord<ReturnRequest>(store, RETURNS, id, (cur) => {
      if (!cur) throw new RangeError(`returns: ${id} not found`);
      if (cur.status === to) return undefined;
      if (!from.includes(cur.status)) throw new RangeError(`returns: ${id} cannot go from ${cur.status} to ${to}`);
      const next = structuredClone(cur);
      next.status = to;
      next.updatedAt = at;
      next.history.push({ at, status: to, ...(extra.by ? { by: extra.by } : {}), ...(extra.message ? { message: extra.message } : {}) });
      patch?.(next);
      return next;
    });
    return rec!.value;
  }

  async function amountFor(ret: ReturnRequest): Promise<{ total: number; shipping: number }> {
    const order = await orders.get(ret.orderId);
    if (!order) throw new RangeError(`returns: order ${ret.orderId} not found`);
    const others = (await forOrder(ret.orderId)).filter((r) => r.id !== ret.id && open(r) && r.createdAt <= ret.createdAt);
    const r = refundForReturn(order.quote, ret.lines, { previous: others.flatMap((o) => o.lines), shippingRule: rule, shippingDone: others.some((o) => (o.shippingRefund ?? 0) > 0) });
    return { total: r.total, shipping: r.shipping };
  }

  const repo = {
    store,
    forOrder,

    async get(id: string): Promise<ReturnRequest | null> {
      return (await store.get<ReturnRequest>(RETURNS, id))?.value ?? null;
    },

    /** Newest first. */
    async list(q: { status?: ReturnStatus | ReturnStatus[] } = {}): Promise<ReturnRequest[]> {
      const st = q.status === undefined ? null : new Set(Array.isArray(q.status) ? q.status : [q.status]);
      return (await listAll<ReturnRequest>(store, RETURNS, { reverse: true })).map((r) => r.value).filter((r) => !st || st.has(r.status));
    },

    /** The withdrawal deadline of an order (null before delivery unless `allowBeforeDelivery`). */
    deadline(order: StoredOrder): Date | null {
      const from = order.deliveredAt ?? (opts.allowBeforeDelivery ? order.tracking?.shippedAt : undefined);
      return from ? new Date(Date.parse(from) + windowDays * 86_400_000) : null;
    },

    /** A buyer's request. Fails with a code the page can translate. */
    async request(input: { orderNumber: string; email: string; lines: { lineIndex: number; qty: number }[]; reason: string; note?: string }): Promise<{ ok: true; ret: ReturnRequest } | { ok: false; code: ReturnErrorCode }> {
      const order = await orders.get(String(input.orderNumber ?? "").trim());
      const email = String(input.email ?? "").trim().toLowerCase();
      if (!order || !safeEqual(order.buyer.email.toLowerCase(), email)) return { ok: false, code: "not-found" };
      const deadline = repo.deadline(order);
      if (!deadline) return { ok: false, code: "not-delivered" };
      if (now().getTime() > deadline.getTime()) return { ok: false, code: "window-closed" };
      const previous = (await forOrder(order.id)).filter(open);
      const used = new Map<number, number>();
      for (const l of previous.flatMap((r) => r.lines)) used.set(l.lineIndex, (used.get(l.lineIndex) ?? 0) + l.qty);
      const lines: ReturnLine[] = [];
      const seen = new Set<number>();
      for (const l of input.lines ?? []) {
        const q = order.quote.lines[l?.lineIndex];
        if (!q || seen.has(l.lineIndex) || !Number.isInteger(l.qty) || l.qty < 1) return { ok: false, code: "bad-lines" };
        if (l.qty > q.qty - (used.get(l.lineIndex) ?? 0)) return { ok: false, code: "nothing-left" };
        seen.add(l.lineIndex);
        lines.push({ lineIndex: l.lineIndex, qty: l.qty, name: q.name, ...(q.sku ? { sku: q.sku } : {}) });
      }
      if (!lines.length) return { ok: false, code: "bad-lines" };
      const at = now().toISOString();
      const ret: ReturnRequest = {
        id: newId("ret"),
        orderId: order.id,
        status: "requested",
        lines,
        reason: String(input.reason ?? "").trim().slice(0, 200) || "unspecified",
        ...(input.note?.trim() ? { note: input.note.trim().slice(0, 2000) } : {}),
        createdAt: at,
        updatedAt: at,
        history: [{ at, status: "requested" }],
      };
      await store.put(RETURNS, ret.id, ret, { ifVersion: 0 });
      await store.put(RETURNS_BY_ORDER, `${order.id}|${ret.id}`, { id: ret.id });
      if (canTransition(order.status, "return_requested")) await orders.transition(order.id, "return_requested", { message: ret.id });
      else await orders.log(order.id, "return", `requested ${ret.id}`);
      await emit(ret);
      return { ok: true, ret };
    },

    /** Accepts the request and fixes the refund amount. */
    async approve(id: string, extra: { by?: string; message?: string } = {}): Promise<ReturnRequest> {
      const cur = await repo.get(id);
      if (!cur) throw new RangeError(`returns: ${id} not found`);
      const amount = await amountFor(cur);
      const ret = await move(id, "approved", ["requested"], extra, (r) => {
        r.refundAmount = amount.total;
        r.shippingRefund = amount.shipping;
      });
      await orders.log(ret.orderId, "return", `approved ${id}`, extra.by);
      await emit(ret);
      return ret;
    },

    /** Declines it; the order goes back to `delivered` when no other return is open. */
    async reject(id: string, extra: { by?: string; message?: string } = {}): Promise<ReturnRequest> {
      const ret = await move(id, "rejected", ["requested", "approved"], extra);
      const order = await orders.get(ret.orderId);
      const stillOpen = (await forOrder(ret.orderId)).some((r) => r.id !== id && (r.status === "requested" || r.status === "approved"));
      if (order?.status === "return_requested" && !stillOpen) await orders.transition(order.id, "delivered", { by: extra.by, message: `return ${id} rejected` });
      else await orders.log(ret.orderId, "return", `rejected ${id}`, extra.by);
      await emit(ret);
      return ret;
    },

    /** The parcel arrived: restocks (unless `restock: false`) and moves the order to `returned`. */
    async receive(id: string, extra: { by?: string; restock?: boolean } = {}): Promise<ReturnRequest> {
      const ret = await move(id, "received", ["approved"], extra);
      if (extra.restock !== false && opts.inventory && !ret.restocked) {
        for (const l of ret.lines) if (l.sku) await opts.inventory.adjust(l.sku, l.qty, "return", { ref: id, by: extra.by });
        await updateRecord<ReturnRequest>(store, RETURNS, id, (cur) => (cur ? { ...cur, restocked: true } : undefined));
        ret.restocked = true;
      }
      const order = await orders.get(ret.orderId);
      if (order && canTransition(order.status, "returned")) await orders.transition(order.id, "returned", { by: extra.by, message: id });
      await emit(ret);
      return ret;
    },

    /**
     * Records the refund after the provider confirmed it (call `refundV2` / `createPaytrRefund`
     * first). Adds it to the order, whose status becomes refunded or partially_refunded.
     */
    async markRefunded(id: string, extra: { ref?: string; by?: string; amount?: number; holdKey?: string } = {}): Promise<ReturnRequest> {
      const cur = await repo.get(id);
      if (!cur) throw new RangeError(`returns: ${id} not found`);
      if (cur.status === "refunded") return cur;
      const amount = extra.amount ?? cur.refundAmount ?? (await amountFor(cur)).total;
      // Only the request that actually moves the return records the money on the order.
      let moved = false;
      const ret = await move(id, "refunded", ["approved", "received"], { by: extra.by }, (r) => {
        moved = true;
        r.refundAmount = amount;
        if (extra.ref) r.refundRef = extra.ref;
      });
      if (!moved) {
        if (extra.holdKey) await orders.releaseRefundHold(ret.orderId, extra.holdKey);
        return ret;
      }
      if (amount > 0) await orders.addRefund(ret.orderId, { amount, returnId: id, ref: extra.ref, by: extra.by, reason: ret.reason, ...(extra.holdKey ? { holdKey: extra.holdKey } : {}) });
      await emit(ret);
      return ret;
    },
  };
  return repo;
}

export type ReturnRepo = ReturnType<typeof createReturnRepo>;
