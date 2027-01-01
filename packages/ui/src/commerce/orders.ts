/**
 * Orders over a `DataStore`: the full record behind the admin's order list and the public
 * order-tracking page. React-free.
 *
 * An order starts from the checkout snapshot (`OrderSnapshot`, status `pending_payment`) or straight
 * from a paid order (`PaidOrder`, status `paid`), then moves through an enforced status machine:
 *
 *   pending_payment → paid | cancelled
 *   paid            → processing | shipped | cancelled | refunded | partially_refunded
 *   processing      → shipped | cancelled | refunded | partially_refunded
 *   shipped         → delivered | return_requested | refunded | partially_refunded
 *   delivered       → return_requested | refunded | partially_refunded
 *   return_requested→ returned | delivered (return rejected) | refunded | partially_refunded
 *   returned        → refunded | partially_refunded
 *   partially_refunded → processing | shipped | delivered | return_requested | returned | refunded | partially_refunded
 *   cancelled, refunded: final
 *
 * Every change appends a timeline event; internal notes, tracking and refunds live on the record.
 *
 * ```ts
 * const orders = createOrderRepo(store, { onEvent: statusNotifier });
 * await orders.recordPayment(paid);                        // idempotent, from the payment callback
 * await orders.transition(id, "processing", { by: "admin@example.com" });
 * await orders.setTracking(id, { carrier: "yurtici", number: "123456789012" }); // → shipped
 * const page = await orders.list({ status: ["paid", "processing"], q: "deniz@" });
 * const view = await orders.lookup(number, email);          // public tracking page
 * ```
 *
 * Keys: `orders` (key = order number, the source of truth), `orders_by_time`
 * (`<createdAt ISO>|<number>` → summary; list with `reverse` for newest first) and `orders_by_email`
 * (`<email>|<createdAt>|<number>`). The two index collections are written right after the order;
 * a crash in between can leave a stale or missing summary, which `reindex()` repairs (run it after
 * an incident or from a nightly cron). Lists re-read nothing from the source, so a summary can lag
 * by that one write; `get` and `lookup` always read the source.
 */
import { DataConflictError, encodeCursor, isConflict, type DataStore } from "../data/types";
import { listAll, newId, updateRecord } from "../data/helpers";
import { safeEqual } from "../payments/crypto";
import type { OrderBuyer, OrderSnapshot, PaidOrder } from "./order";
import type { Quote } from "./pricing";
import type { OrderStore } from "./store";
import { trackingUrl } from "./carriers";

export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded"
  | "partially_refunded"
  | "return_requested"
  | "returned";

export const ORDER_STATUSES: readonly OrderStatus[] = ["pending_payment", "paid", "processing", "shipped", "delivered", "cancelled", "refunded", "partially_refunded", "return_requested", "returned"];

const REFUNDS: OrderStatus[] = ["refunded", "partially_refunded"];

/** Allowed next statuses for each status. */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  pending_payment: ["paid", "cancelled"],
  paid: ["processing", "shipped", "cancelled", ...REFUNDS],
  processing: ["shipped", "cancelled", ...REFUNDS],
  shipped: ["delivered", "return_requested", ...REFUNDS],
  delivered: ["return_requested", ...REFUNDS],
  return_requested: ["returned", "delivered", ...REFUNDS],
  returned: [...REFUNDS],
  partially_refunded: ["processing", "shipped", "delivered", "return_requested", "returned", ...REFUNDS],
  cancelled: [],
  refunded: [],
};

export const canTransition = (from: OrderStatus, to: OrderStatus) => ORDER_TRANSITIONS[from]?.includes(to) ?? false;

export interface OrderEvent {
  at: string;
  type: "created" | "status" | "payment" | "tracking" | "refund" | "note" | "return" | "stock";
  from?: OrderStatus;
  to?: OrderStatus;
  message?: string;
  by?: string;
}

export interface OrderNote {
  id: string;
  at: string;
  by?: string;
  text: string;
}

export interface OrderTracking {
  /** Carrier id from the registry ("yurtici", "aras" …) or free text. */
  carrier: string;
  number: string;
  /** Tracking page; filled from the carrier registry when omitted. */
  url?: string;
  shippedAt: string;
}

export interface OrderPayment {
  provider: "iyzico" | "paytr" | string;
  paidAt: string;
  paymentId?: string;
  paidPrice?: string;
  installment?: number;
  /** iyzico paymentTransactionId per basket item, when you keep them (needed for the v1 refund API). */
  itemTransactions?: Record<string, string>;
}

export interface OrderRefund {
  id: string;
  at: string;
  /** Minor units. */
  amount: number;
  reason?: string;
  /** Provider reference (iyzico paymentTransactionId / PayTR reference_no). */
  ref?: string;
  returnId?: string;
  by?: string;
}

export interface StoredOrder {
  v: 1;
  /** Order number (the provider's basket id / merchant_oid). */
  id: string;
  createdAt: string;
  updatedAt: string;
  locale: "tr" | "en";
  quote: Quote;
  buyer: OrderBuyer;
  note?: string;
  status: OrderStatus;
  payment?: OrderPayment;
  tracking?: OrderTracking;
  deliveredAt?: string;
  cancelledAt?: string;
  refunds: OrderRefund[];
  /** Sum of `refunds`, minor units. */
  refunded: number;
  /**
   * A refund claimed with `holdRefund` and not yet recorded: set before the provider is called so a
   * second request (double click, retry) cannot send the same money again. Expires after 10 minutes.
   */
  refundHold?: { key: string; amount: number; at: string; reference: string; by?: string };
  timeline: OrderEvent[];
  notes: OrderNote[];
}

/** What lists show; also the index value. */
export interface OrderSummary {
  id: string;
  createdAt: string;
  status: OrderStatus;
  email: string;
  name: string;
  total: number;
  currency: string;
}

/** What the public tracking page may show: no internal notes, no internal timeline authors. */
export interface PublicOrderView {
  id: string;
  createdAt: string;
  status: OrderStatus;
  quote: Quote;
  tracking?: OrderTracking;
  deliveredAt?: string;
  refunded: number;
  timeline: { at: string; type: OrderEvent["type"]; to?: OrderStatus }[];
}

export class OrderTransitionError extends Error {
  readonly code = "invalid-transition" as const;
  constructor(
    readonly orderId: string,
    readonly from: OrderStatus,
    readonly to: OrderStatus,
  ) {
    super(`orders: ${orderId} cannot go from ${from} to ${to}`);
    this.name = "OrderTransitionError";
  }
}

/** Another refund on this order is still being sent to the payment provider. */
export class RefundInProgressError extends Error {
  constructor(readonly orderId: string) {
    super(`orders: a refund for ${orderId} is already in progress`);
    this.name = "RefundInProgressError";
  }
}

/** How long a refund hold blocks other refunds when its request never finished. */
export const REFUND_HOLD_MS = 10 * 60 * 1000;

export class OrderNotFoundError extends Error {
  readonly code = "not-found" as const;
  constructor(readonly orderId: string) {
    super(`orders: ${orderId} not found`);
    this.name = "OrderNotFoundError";
  }
}

export interface OrderChange {
  order: StoredOrder;
  event: OrderEvent;
}

export interface OrderRepoOptions {
  now?: () => Date;
  /** Runs after each timeline event is stored (emails, webhooks). Errors are passed to `log`, never thrown. */
  onEvent?: (change: OrderChange) => Promise<void> | void;
  log?: (message: string, detail?: unknown) => void;
  retries?: number;
}

export interface OrderListQuery {
  status?: OrderStatus | OrderStatus[];
  /** ISO time, inclusive. */
  from?: string;
  /** ISO time, exclusive. */
  to?: string;
  /** Order number, email or name fragment (case-insensitive). */
  q?: string;
  /** Default 50, max 200. */
  limit?: number;
  cursor?: string;
}

export const ORDERS = "orders";
export const ORDERS_BY_TIME = "orders_by_time";
export const ORDERS_BY_EMAIL = "orders_by_email";

const fold = (s: string) => s.normalize("NFC").toLocaleLowerCase("tr").replace(/ı/g, "i");

export const summarize = (o: StoredOrder): OrderSummary => ({
  id: o.id,
  createdAt: o.createdAt,
  status: o.status,
  email: o.buyer.email,
  name: `${o.buyer.name} ${o.buyer.surname}`.trim(),
  total: o.quote.total,
  currency: o.quote.currency,
});

const timeKey = (o: Pick<StoredOrder, "createdAt" | "id">) => `${o.createdAt}|${o.id}`;
const emailKey = (o: Pick<StoredOrder, "createdAt" | "id" | "buyer">) => `${o.buyer.email.toLowerCase()}|${o.createdAt}|${o.id}`;

export function publicView(o: StoredOrder): PublicOrderView {
  return {
    id: o.id,
    createdAt: o.createdAt,
    status: o.status,
    quote: o.quote,
    ...(o.tracking ? { tracking: o.tracking } : {}),
    ...(o.deliveredAt ? { deliveredAt: o.deliveredAt } : {}),
    refunded: o.refunded,
    timeline: o.timeline.filter((e) => e.type !== "note" && e.type !== "stock").map((e) => ({ at: e.at, type: e.type, ...(e.to ? { to: e.to } : {}) })),
  };
}

export function createOrderRepo(store: DataStore, opts: OrderRepoOptions = {}) {
  const now = opts.now ?? (() => new Date());
  const retries = opts.retries ?? 20;
  const log = opts.log ?? ((m: string, d?: unknown) => console.error(`[orders] ${m}`, d ?? ""));

  async function index(order: StoredOrder) {
    const sum = summarize(order);
    await store.put(ORDERS_BY_TIME, timeKey(order), sum);
    await store.put(ORDERS_BY_EMAIL, emailKey(order), sum);
  }

  async function emit(order: StoredOrder, event: OrderEvent) {
    if (!opts.onEvent) return;
    try {
      await opts.onEvent({ order, event });
    } catch (error) {
      log("onEvent failed", (error as Error).message);
    }
  }

  /** Read-modify-write of one order with CAS; `fn` returns the events to append, or null for no change. */
  async function change(id: string, fn: (o: StoredOrder) => OrderEvent[] | null, o: { ifVersion?: number } = {}): Promise<{ order: StoredOrder; events: OrderEvent[] }> {
    let events: OrderEvent[] = [];
    let missing = false;
    let versionMismatch = false;
    const rec = await updateRecord<StoredOrder>(
      store,
      ORDERS,
      id,
      (cur, record) => {
        events = [];
        missing = !cur;
        if (!cur) return undefined;
        if (o.ifVersion !== undefined && record!.version !== o.ifVersion) {
          versionMismatch = true;
          return undefined;
        }
        const next = structuredClone(cur);
        const ev = fn(next);
        // null: no change. []: a write without a timeline event (refund holds).
        if (!ev) return undefined;
        events = ev;
        next.timeline.push(...ev);
        next.updatedAt = ev.length ? ev[ev.length - 1]!.at : now().toISOString();
        return next;
      },
      { retries },
    );
    if (missing || !rec) throw new OrderNotFoundError(id);
    if (versionMismatch) throw new DataConflictError(ORDERS, id, o.ifVersion!, rec.version);
    if (events.length) {
      await index(rec.value);
      for (const e of events) await emit(rec.value, e);
    }
    return { order: rec.value, events };
  }

  const statusEvent = (o: StoredOrder, to: OrderStatus, at: string, extra: { by?: string; message?: string } = {}): OrderEvent => {
    if (!canTransition(o.status, to)) throw new OrderTransitionError(o.id, o.status, to);
    const ev: OrderEvent = { at, type: "status", from: o.status, to, ...(extra.by ? { by: extra.by } : {}), ...(extra.message ? { message: extra.message } : {}) };
    o.status = to;
    if (to === "delivered") o.deliveredAt = at;
    if (to === "cancelled") o.cancelledAt = at;
    return ev;
  };

  function fresh(snapshot: OrderSnapshot, status: OrderStatus, at: string): StoredOrder {
    return {
      v: 1,
      id: snapshot.id,
      createdAt: snapshot.createdAt,
      updatedAt: at,
      locale: snapshot.locale,
      quote: snapshot.quote,
      buyer: snapshot.buyer,
      ...(snapshot.note ? { note: snapshot.note } : {}),
      status,
      refunds: [],
      refunded: 0,
      timeline: [{ at, type: "created", to: status }],
      notes: [],
    };
  }

  const paymentOf = (paid: PaidOrder): OrderPayment => ({
    provider: paid.provider,
    paidAt: paid.paidAt,
    ...(paid.paymentId ? { paymentId: paid.paymentId } : {}),
    ...(paid.paidPrice ? { paidPrice: paid.paidPrice } : {}),
    ...(paid.installment ? { installment: paid.installment } : {}),
  });

  const repo = {
    store,

    async get(id: string): Promise<StoredOrder | null> {
      return (await store.get<StoredOrder>(ORDERS, id))?.value ?? null;
    },

    /** Stores a checkout snapshot as `pending_payment`. Idempotent: returns the existing order when the number is taken. */
    async createPending(snapshot: OrderSnapshot): Promise<{ order: StoredOrder; created: boolean }> {
      const at = now().toISOString();
      const order = fresh(snapshot, "pending_payment", at);
      try {
        await store.put(ORDERS, order.id, order, { ifVersion: 0 });
      } catch (e) {
        if (!isConflict(e)) throw e;
        return { order: (await repo.get(order.id))!, created: false };
      }
      await index(order);
      await emit(order, order.timeline[0]!);
      return { order, created: true };
    },

    /**
     * Records a successful payment. Creates the order as `paid` when it does not exist, moves a
     * `pending_payment` order to `paid`, reopens an unpaid `cancelled` order as `paid` (the payment
     * came late), and does nothing for an order already past that.
     * `created` is true only the first time: run side effects (emails) only then.
     */
    async recordPayment(paid: PaidOrder): Promise<{ order: StoredOrder; created: boolean }> {
      const at = now().toISOString();
      const order = fresh(paid, "paid", at);
      order.payment = paymentOf(paid);
      order.timeline.push({ at, type: "payment", message: paid.provider });
      try {
        await store.put(ORDERS, order.id, order, { ifVersion: 0 });
        await index(order);
        for (const e of order.timeline) await emit(order, e);
        return { order, created: true };
      } catch (e) {
        if (!isConflict(e)) throw e;
      }
      let first = false;
      const { order: updated } = await change(paid.id, (o) => {
        first = false;
        if (o.status === "cancelled" && !o.payment && o.refunded === 0) {
          // The payment arrived after the unpaid order was cancelled (provider retries, a slow
          // 3-D Secure step). The buyer was charged: reopen it as paid so it can be shipped or
          // refunded, instead of dropping the money on a final status.
          first = true;
          o.payment = paymentOf(paid);
          delete o.cancelledAt;
          const from = o.status;
          o.status = "paid";
          return [
            { at, type: "payment", message: paid.provider },
            { at, type: "status", from, to: "paid", message: "payment arrived after the order was cancelled" },
          ];
        }
        if (o.status !== "pending_payment") return null;
        first = true;
        o.payment = paymentOf(paid);
        return [{ at, type: "payment", message: paid.provider }, statusEvent(o, "paid", at)];
      });
      return { order: updated, created: first };
    },

    /** Moves to `to` when the machine allows it (`OrderTransitionError` otherwise). `ifVersion` guards admin edits. */
    async transition(id: string, to: OrderStatus, extra: { by?: string; message?: string; ifVersion?: number } = {}): Promise<StoredOrder> {
      const at = now().toISOString();
      return (await change(id, (o) => (o.status === to ? null : [statusEvent(o, to, at, extra)]), { ifVersion: extra.ifVersion })).order;
    },

    /** Adds an internal note (never shown to the buyer). */
    async addNote(id: string, text: string, by?: string): Promise<StoredOrder> {
      const body = String(text ?? "").trim().slice(0, 4000);
      if (!body) throw new TypeError("orders: note is empty");
      const at = now().toISOString();
      return (
        await change(id, (o) => {
          o.notes.push({ id: newId("note"), at, ...(by ? { by } : {}), text: body });
          return [{ at, type: "note", ...(by ? { by } : {}) }];
        })
      ).order;
    },

    /** Saves tracking and, unless `markShipped: false`, moves the order to `shipped`. */
    async setTracking(id: string, t: { carrier: string; number: string; url?: string }, extra: { by?: string; markShipped?: boolean } = {}): Promise<StoredOrder> {
      const number = String(t.number ?? "").trim();
      if (!number) throw new TypeError("orders: tracking number is empty");
      const at = now().toISOString();
      const url = t.url ?? trackingUrl(t.carrier, number) ?? undefined;
      return (
        await change(id, (o) => {
          const events: OrderEvent[] = [];
          o.tracking = { carrier: t.carrier, number, ...(url ? { url } : {}), shippedAt: o.tracking?.shippedAt ?? at };
          events.push({ at, type: "tracking", message: `${t.carrier} ${number}`, ...(extra.by ? { by: extra.by } : {}) });
          if (extra.markShipped !== false && o.status !== "shipped" && canTransition(o.status, "shipped")) events.push(statusEvent(o, "shipped", at, extra));
          return events;
        })
      ).order;
    },

    /**
     * Records money sent back (after the provider confirmed it). Status becomes `refunded` when the
     * refunds reach the order total, else `partially_refunded`.
     */
    async addRefund(id: string, r: { amount: number; reason?: string; ref?: string; returnId?: string; by?: string; holdKey?: string }): Promise<StoredOrder> {
      if (!Number.isInteger(r.amount) || r.amount <= 0) throw new RangeError("orders: refund amount must be a positive whole number of minor units");
      const at = now().toISOString();
      return (
        await change(id, (o) => {
          if (r.holdKey && o.refundHold?.key === r.holdKey) delete o.refundHold;
          if (o.refunded + r.amount > o.quote.total) throw new RangeError(`orders: refunds would exceed the order total (${o.refunded} + ${r.amount} > ${o.quote.total})`);
          const refund: OrderRefund = { id: newId("rfd"), at, amount: r.amount, ...(r.reason ? { reason: r.reason } : {}), ...(r.ref ? { ref: r.ref } : {}), ...(r.returnId ? { returnId: r.returnId } : {}), ...(r.by ? { by: r.by } : {}) };
          o.refunds.push(refund);
          o.refunded += r.amount;
          const to: OrderStatus = o.refunded >= o.quote.total ? "refunded" : "partially_refunded";
          const events: OrderEvent[] = [{ at, type: "refund", message: String(r.amount), ...(r.by ? { by: r.by } : {}) }];
          if (o.status !== to) events.push(statusEvent(o, to, at, { by: r.by }));
          return events;
        })
      ).order;
    },

    /**
     * Claims a refund before the payment provider is called (compare-and-set): throws
     * `RefundInProgressError` while another hold is live and `RangeError` when `amount` exceeds what
     * is left. `reference` is the same for every attempt at the same refund, so a provider that
     * de-duplicates on it refuses a resend. Finish with `addRefund({ holdKey })` or `releaseRefundHold`.
     */
    async holdRefund(id: string, amount: number, extra: { by?: string } = {}): Promise<{ order: StoredOrder; key: string; reference: string }> {
      if (!Number.isInteger(amount) || amount <= 0) throw new RangeError("orders: refund amount must be a positive whole number of minor units");
      const key = newId("rh");
      let reference = "";
      const { order } = await change(id, (o) => {
        const t = now().getTime();
        if (o.refundHold && t - Date.parse(o.refundHold.at) < REFUND_HOLD_MS) throw new RefundInProgressError(id);
        if (o.refunded + amount > o.quote.total) throw new RangeError(`orders: refunds would exceed the order total (${o.refunded} + ${amount} > ${o.quote.total})`);
        reference = `${o.id}R${o.refunds.length + 1}`.replace(/[^A-Za-z0-9]/g, "");
        o.refundHold = { key, amount, at: new Date(t).toISOString(), reference, ...(extra.by ? { by: extra.by } : {}) };
        return [];
      });
      return { order, key, reference };
    },

    /** Drops a refund hold (the provider refused, or nothing was sent). No-op when `key` is not the live hold. */
    async releaseRefundHold(id: string, key: string): Promise<void> {
      await change(id, (o) => {
        if (o.refundHold?.key !== key) return null;
        delete o.refundHold;
        return [];
      });
    },

    /** Appends a free event (returns, stock warnings) without changing the status. */
    async log(id: string, type: OrderEvent["type"], message: string, by?: string): Promise<StoredOrder> {
      const at = now().toISOString();
      return (await change(id, () => [{ at, type, message, ...(by ? { by } : {}) }])).order;
    },

    /**
     * The order for the public tracking page when the email matches (case-insensitive, constant
     * time). Null for an unknown number or a wrong email, so the page cannot tell them apart.
     */
    async lookup(number: string, email: string): Promise<PublicOrderView | null> {
      const id = String(number ?? "").trim().toUpperCase();
      if (!id || id.length > 64) return null;
      const order = (await repo.get(id)) ?? (id !== number.trim() ? await repo.get(number.trim()) : null);
      const given = String(email ?? "").trim().toLowerCase();
      if (!order) {
        safeEqual(given, "x@invalid.example");
        return null;
      }
      return safeEqual(order.buyer.email.toLowerCase(), given) ? publicView(order) : null;
    },

    /** Newest first. Filters by status, time range and a search text; pages with `cursor`. */
    async list(q: OrderListQuery = {}): Promise<{ items: OrderSummary[]; cursor?: string }> {
      const limit = Math.min(200, Math.max(1, q.limit ?? 50));
      const statuses = q.status === undefined ? null : new Set(Array.isArray(q.status) ? q.status : [q.status]);
      const text = q.q ? fold(q.q.trim()) : "";
      const emailExact = text.includes("@") && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);
      const collection = emailExact ? ORDERS_BY_EMAIL : ORDERS_BY_TIME;
      const prefix = emailExact ? `${text}|` : undefined;
      const items: OrderSummary[] = [];
      let cursor = q.cursor;
      let last: string | undefined;
      // Scan index pages until the page is full; the cursor continues after the last key looked at.
      for (;;) {
        const page = await store.list<OrderSummary>(collection, {
          prefix,
          ...(emailExact ? {} : { start: q.from, end: q.to ? q.to : undefined }),
          reverse: true,
          limit: 200,
          cursor,
        });
        let full = false;
        for (const rec of page.items) {
          last = rec.key;
          const s = rec.value;
          if (emailExact && ((q.from && s.createdAt < q.from) || (q.to && s.createdAt >= q.to))) continue;
          if (statuses && !statuses.has(s.status)) continue;
          if (text && !emailExact && !fold(`${s.id} ${s.email} ${s.name}`).includes(text)) continue;
          items.push(s);
          if (items.length >= limit) {
            full = true;
            break;
          }
        }
        if (full) {
          const more = last !== page.items[page.items.length - 1]?.key || !!page.cursor;
          return { items, ...(more ? { cursor: encodeCursor(last!) } : {}) };
        }
        if (!page.cursor) return { items };
        cursor = page.cursor;
      }
    },

    /** Orders of one customer, newest first. */
    async byEmail(email: string, limit = 50): Promise<OrderSummary[]> {
      const page = await store.list<OrderSummary>(ORDERS_BY_EMAIL, { prefix: `${email.trim().toLowerCase()}|`, reverse: true, limit });
      return page.items.map((i) => i.value);
    },

    /** Cancels `pending_payment` orders created before `before` (abandoned payments). Returns their numbers. */
    async cancelStale(before: Date, by = "system"): Promise<string[]> {
      const stale = await listAll<OrderSummary>(store, ORDERS_BY_TIME, { end: before.toISOString() });
      const done: string[] = [];
      for (const { value: s } of stale) {
        if (s.status !== "pending_payment") continue;
        try {
          await repo.transition(s.id, "cancelled", { by, message: "payment not completed" });
          done.push(s.id);
        } catch (e) {
          if (!(e instanceof OrderTransitionError)) throw e;
        }
      }
      return done;
    },

    /** Rebuilds both index collections from the orders (repairs a crash between writes). */
    async reindex(): Promise<number> {
      const all = await listAll<StoredOrder>(store, ORDERS);
      const wantTime = new Set(all.map((r) => timeKey(r.value)));
      const wantEmail = new Set(all.map((r) => emailKey(r.value)));
      for (const r of all) await index(r.value);
      for (const r of await listAll(store, ORDERS_BY_TIME)) if (!wantTime.has(r.key)) await store.delete(ORDERS_BY_TIME, r.key);
      for (const r of await listAll(store, ORDERS_BY_EMAIL)) if (!wantEmail.has(r.key)) await store.delete(ORDERS_BY_EMAIL, r.key);
      return all.length;
    },
  };
  return repo;
}

export type OrderRepo = ReturnType<typeof createOrderRepo>;

/**
 * The PayTR checkout's `OrderStore` on top of a `DataStore` (SQLite, D1, Postgres …), so one
 * database holds everything. `markPaid` is a compare-and-set create: atomic on atomic stores.
 *
 * Collections: `checkout_sessions` (key = order number, `{ snapshot, expiresAt }`) and
 * `paid_markers` (key = order number, `{ at, expiresAt }`). Expired entries read as missing; an
 * expired paid marker can be claimed again.
 */
export function dataOrderStore(store: DataStore, opts: { now?: () => number } = {}): OrderStore {
  const now = opts.now ?? Date.now;
  const SESSIONS = "checkout_sessions";
  const PAID = "paid_markers";
  return {
    async put(id, snapshot, ttlSeconds) {
      await store.put(SESSIONS, id, { snapshot, expiresAt: now() + ttlSeconds * 1000 });
    },
    async get(id) {
      const rec = await store.get<{ snapshot: OrderSnapshot; expiresAt: number }>(SESSIONS, id);
      if (!rec || rec.value.expiresAt <= now()) return null;
      const s = rec.value.snapshot;
      return s?.v === 1 && typeof s.id === "string" ? s : null;
    },
    async markPaid(id, ttlSeconds = 30 * 24 * 3600) {
      const value = { at: new Date(now()).toISOString(), expiresAt: now() + ttlSeconds * 1000 };
      const cur = await store.get<{ expiresAt: number }>(PAID, id);
      if (cur && cur.value.expiresAt > now()) return false;
      try {
        await store.put(PAID, id, value, { ifVersion: cur?.version ?? 0 });
        return true;
      } catch (e) {
        if (isConflict(e)) return false;
        throw e;
      }
    },
    async delete(id) {
      await store.delete(SESSIONS, id);
    },
  };
}
