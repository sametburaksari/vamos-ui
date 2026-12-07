/**
 * The optional database half of both checkouts (iyzico `createCheckout`, `createPaytrCheckout`):
 * stock reservations and stored orders. Without `inventory` and `orders` every step is a no-op, so
 * the cookie/KV-only checkouts behave exactly as before.
 *
 * ```ts
 * const store = sqliteStore(db);
 * const inventory = createInventory(store);
 * const orders = createOrderRepo(store, { onEvent: mail.orders });
 * export const { start, callback } = createCheckout({ catalog: await catalogFromStore(store, { currency: "TRY", inventory }), iyzico, orderSecret, inventory, orders });
 * ```
 */
import type { Inventory, Shortage, StockLine } from "./inventory";
import type { OrderSnapshot, PaidOrder } from "./order";
import type { OrderRepo } from "./orders";
import type { Quote } from "./pricing";

export interface CheckoutStockOptions {
  /** Reserve stock on start, commit when paid, release when the payment fails. */
  inventory?: Inventory;
  /** Store orders: pending_payment on start, paid on the provider's result. */
  orders?: OrderRepo;
  /** Seconds a reservation holds stock. Default: the provider's order lifetime (iyzico 1 h, PayTR `orderTtlSeconds`). */
  reservationTtlSeconds?: number;
}

/** The SKU per quote line: the catalog's `sku`, else "productId" / "productId:variantId". */
export const quoteStockLines = (quote: Pick<Quote, "lines">): StockLine[] => quote.lines.map((l) => ({ sku: l.sku ?? (l.variantId ? `${l.productId}:${l.variantId}` : l.productId), qty: l.qty }));

export function checkoutStock(opts: CheckoutStockOptions, log: (message: string, detail?: unknown) => void, defaultTtl: number) {
  const { inventory, orders } = opts;
  const ttl = opts.reservationTtlSeconds ?? defaultTtl;
  return {
    enabled: !!(inventory || orders),

    /** Reserve and store as pending. `true`, the shortages, or "unavailable" when the database failed. */
    async begin(order: OrderSnapshot): Promise<true | Shortage[] | "unavailable"> {
      if (!inventory && !orders) return true;
      try {
        if (inventory) {
          const r = await inventory.reserve(quoteStockLines(order.quote), order.id, ttl);
          if (!r.ok) return r.shortages;
        }
        if (orders) await orders.createPending(order);
        return true;
      } catch (error) {
        log("could not reserve stock or store the order", (error as Error).message);
        await inventory?.release(order.id).catch(() => undefined);
        return "unavailable";
      }
    },

    /** Payment failed or never started: give the stock back and cancel the pending order. Never throws. */
    async fail(orderId: string, reason: string): Promise<void> {
      try {
        await inventory?.release(orderId);
      } catch (error) {
        log("could not release stock", (error as Error).message);
      }
      if (!orders) return;
      try {
        const o = await orders.get(orderId);
        if (o?.status === "pending_payment") await orders.transition(orderId, "cancelled", { by: "checkout", message: reason });
      } catch (error) {
        log("could not cancel the pending order", (error as Error).message);
      }
    },

    /**
     * Commit the stock and store the order as paid. Returns true the first time this order is
     * recorded as paid (always true without `orders`), so side effects run once.
     */
    async paid(paid: PaidOrder, o: { throwOnError?: boolean } = {}): Promise<boolean> {
      try {
        const c = inventory ? await inventory.commit(paid.id, quoteStockLines(paid.quote)) : null;
        if (c?.oversold.length) log("paid order took stock that was not reserved for it (oversold)", { order: paid.id, skus: c.oversold });
        if (!orders) return true;
        const { created } = await orders.recordPayment(paid);
        if (c?.late) await orders.log(paid.id, "stock", c.oversold.length ? `oversold: ${c.oversold.join(", ")}` : "stock taken after the reservation expired").catch(() => undefined);
        return created;
      } catch (error) {
        if (o.throwOnError) throw error;
        log("could not commit stock or record the payment", (error as Error).message);
        return true;
      }
    },

    /** The stored order as a snapshot (for a paid callback whose cookie is gone). */
    async stored(orderId: string): Promise<OrderSnapshot | null> {
      if (!orders) return null;
      try {
        const o = await orders.get(orderId);
        if (!o) return null;
        return { v: 1, id: o.id, createdAt: o.createdAt, locale: o.locale, quote: o.quote, buyer: o.buyer, ...(o.note ? { note: o.note } : {}) };
      } catch {
        return null;
      }
    },
  };
}
