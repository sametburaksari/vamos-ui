/**
 * The store-core repositories the admin works with, built once per `DataStore`, plus the jobs the
 * cron endpoint runs (stale payments, stock holds, marketplaces, invoices). React-free.
 */
import { listAll, type DataStore } from "@vamos-ui/react/data";
import {
  createInventory,
  createOrderRepo,
  createProductRepo,
  createReturnRepo,
  statusNotifier,
  ORDERS_BY_TIME,
  type CarrierAdapter,
  type InvoiceProvider,
  type IssuedInvoice,
  type MarketplaceAdapter,
  type OrderChange,
  type OrderStatus,
  type OrderSummary,
  type ReturnRequest,
  type SendMail,
  type StoredOrder,
} from "@vamos-ui/react/commerce/server";
import { configRepo, notificationOn, NOTIFICATION_KINDS, type StoreSettings } from "./config";
import type { PaymentRefunder } from "./refunders";

export const JOBS = "commerce_jobs";
export const INVOICES = "commerce_invoices";

export interface CommerceMailOptions {
  send: SendMail;
  siteName?: string;
  /** Link to the public order page in buyer emails. */
  trackUrl?: (order: StoredOrder) => string | undefined;
}

export interface CommerceServiceOptions {
  now?: () => Date;
  log?: (message: string, detail?: unknown) => void;
  /** Buyer status emails (each kind can be turned off in the store settings). */
  mail?: CommerceMailOptions;
  onOrderEvent?: (change: OrderChange) => Promise<void> | void;
  onReturnEvent?: (ret: ReturnRequest, order: StoredOrder) => Promise<void> | void;
  refunders?: PaymentRefunder[];
  invoiceProvider?: InvoiceProvider;
  marketplaces?: MarketplaceAdapter[];
  carriers?: CarrierAdapter[];
}

/** Statuses whose money the shop has (count as revenue, can be invoiced). */
export const PAID_STATUSES: readonly OrderStatus[] = ["paid", "processing", "shipped", "delivered", "return_requested", "returned", "partially_refunded"];

export interface InvoiceRecord {
  orderId: string;
  invoice: IssuedInvoice;
  updatedAt: string;
}

export interface MarketplaceState {
  lastRunAt?: string;
  lastPullAt?: string;
  pulled?: number;
  created?: number;
  pushed?: number;
  rejected?: { sku: string; error: string }[];
  lastError?: string;
}

export function createServices(store: DataStore, opts: CommerceServiceOptions) {
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? ((m: string, d?: unknown) => console.error(`[commerce-admin] ${m}`, d ?? ""));
  const config = configRepo(store, { now });
  const inventory = createInventory(store, { now });
  const products = createProductRepo(store, { now });

  const notifier = async (settings: StoreSettings) =>
    opts.mail
      ? statusNotifier(opts.mail.send, {
          ...(opts.mail.siteName ? { siteName: opts.mail.siteName } : {}),
          ...(opts.mail.trackUrl ? { trackUrl: opts.mail.trackUrl } : {}),
          ...(settings.replyTo ? { replyTo: settings.replyTo } : {}),
          skip: NOTIFICATION_KINDS.filter((k) => !notificationOn(settings, k)),
        })
      : null;

  const orders = createOrderRepo(store, {
    now,
    log,
    onEvent: async (change) => {
      const n = await notifier((await config.settings()).value);
      await n?.orders(change);
      await opts.onOrderEvent?.(change);
    },
  });

  /** Built per call: the window and shipping rule come from the current settings. */
  const returns = (settings: StoreSettings) =>
    createReturnRepo(store, {
      orders,
      inventory,
      windowDays: settings.returns.windowDays,
      shippingRefund: settings.returns.shippingRefund,
      now,
      log,
      onEvent: async (ret, order) => {
        const n = await notifier(settings);
        await n?.returns(ret, order);
        await opts.onReturnEvent?.(ret, order);
      },
    });

  const refunder = (provider: string | undefined) => (provider ? opts.refunders?.find((r) => r.provider === provider) : undefined);

  // ---- invoices ---------------------------------------------------------------------------------
  const invoices = {
    async get(orderId: string): Promise<InvoiceRecord | null> {
      return (await store.get<InvoiceRecord>(INVOICES, orderId))?.value ?? null;
    },
    async save(orderId: string, invoice: IssuedInvoice): Promise<InvoiceRecord> {
      const rec: InvoiceRecord = { orderId, invoice, updatedAt: now().toISOString() };
      await store.put(INVOICES, orderId, rec);
      return rec;
    },
    async list(limit = 50): Promise<InvoiceRecord[]> {
      return (await listAll<InvoiceRecord>(store, INVOICES)).map((r) => r.value).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, limit);
    },
    /** Issues once per order (an issued or pending invoice is returned as is). */
    async issue(order: StoredOrder, by?: string): Promise<InvoiceRecord> {
      const provider = opts.invoiceProvider;
      if (!provider) throw new Error("commerce: no invoice provider");
      const cur = await invoices.get(order.id);
      if (cur && cur.invoice.status !== "cancelled" && cur.invoice.status !== "error") return cur;
      const issued = await provider.issue({ order });
      const rec = await invoices.save(order.id, issued);
      await orders.log(order.id, "note", `invoice ${issued.number || issued.id} ${issued.status}`, by);
      return rec;
    },
  };

  // ---- jobs -------------------------------------------------------------------------------------
  async function jobState<T>(key: string): Promise<T | null> {
    return (await store.get<T>(JOBS, key))?.value ?? null;
  }

  async function syncMarketplace(m: MarketplaceAdapter): Promise<MarketplaceState> {
    const key = `marketplace:${m.id}`;
    const prev = (await jobState<MarketplaceState>(key)) ?? {};
    const at = now();
    const until = at.toISOString();
    const since = prev.lastPullAt ?? new Date(at.getTime() - 24 * 3600_000).toISOString();
    const state: MarketplaceState = { ...prev, lastRunAt: until };
    try {
      let pulled = 0;
      let created = 0;
      for await (const mo of m.pullOrders({ since, until })) {
        pulled++;
        const r = await orders.recordPayment(mo.order);
        if (!r.created) continue;
        created++;
        const lines = mo.order.quote.lines.filter((l) => l.sku).map((l) => ({ sku: l.sku!, qty: l.qty }));
        if (lines.length) await inventory.commit(mo.order.id, lines, { by: m.id });
        await orders.log(mo.order.id, "note", `${m.name} ${mo.externalId}`, m.id);
      }
      const maps = await m.listMappings();
      const avail = await inventory.availability(maps.map((x) => x.sku));
      const items = maps
        .map((x) => {
          const a = avail[x.sku] ?? 0;
          const q = Number.isFinite(a) ? Math.max(0, a) : x.quantityCap;
          return q === undefined ? null : { sku: x.sku, quantity: x.quantityCap !== undefined ? Math.min(q, x.quantityCap) : q };
        })
        .filter((x): x is { sku: string; quantity: number } => !!x);
      const rejected = items.length ? await m.pushStock(items) : [];
      Object.assign(state, { lastPullAt: until, pulled, created, pushed: items.length, rejected, lastError: undefined });
      delete state.lastError;
    } catch (e) {
      state.lastError = (e as Error).message?.slice(0, 500) || "failed";
      log(`marketplace ${m.id} sync failed`, state.lastError);
    }
    await store.put(JOBS, key, state);
    return state;
  }

  /** Refreshes pending invoices and, with auto-issue on, issues for paid orders past the payment window. */
  async function invoiceJobs(settings: StoreSettings): Promise<{ refreshed: number; issued: number; failed: number }> {
    const out = { refreshed: 0, issued: 0, failed: 0 };
    const provider = opts.invoiceProvider;
    if (!provider) return out;
    if (provider.get) {
      for (const rec of (await listAll<InvoiceRecord>(store, INVOICES)).map((r) => r.value).filter((r) => r.invoice.status === "pending")) {
        try {
          const fresh = await provider.get(rec.invoice.id);
          if (fresh && fresh.status !== rec.invoice.status) {
            await invoices.save(rec.orderId, fresh);
            out.refreshed++;
          }
        } catch (e) {
          out.failed++;
          log("invoice refresh failed", (e as Error).message);
        }
      }
    }
    if (!settings.invoices.autoIssue) return out;
    const state = (await jobState<{ cursor?: string }>("invoices")) ?? {};
    const end = new Date(now().getTime() - settings.pendingPaymentMinutes * 60_000).toISOString();
    const start = state.cursor ?? new Date(now().getTime() - 7 * 86_400_000).toISOString();
    if (start >= end) return out;
    const page = await store.list<OrderSummary>(ORDERS_BY_TIME, { start, end, limit: 50 });
    let cursor = start;
    for (const { key, value: s } of page.items) {
      if (key === state.cursor) continue; // `start` is inclusive: the last key done last time
      if (PAID_STATUSES.includes(s.status) && !(await invoices.get(s.id))) {
        const order = await orders.get(s.id);
        try {
          if (order) {
            await invoices.issue(order, "cron");
            out.issued++;
          }
        } catch (e) {
          out.failed++;
          log(`invoice for ${s.id} failed`, (e as Error).message);
          break; // retry from here next run
        }
      }
      cursor = key;
    }
    await store.put(JOBS, "invoices", { cursor });
    return out;
  }

  /** Everything the cron runs, in order. Each step reports; one failing step does not stop the rest. */
  async function runCron() {
    const at = now();
    const { value: settings } = await config.settings();
    const result: Record<string, unknown> = { at: at.toISOString() };
    const step = async (name: string, fn: () => Promise<unknown>) => {
      try {
        result[name] = await fn();
      } catch (e) {
        result[name] = { error: (e as Error).message };
        log(`cron step ${name} failed`, (e as Error).message);
      }
    };
    await step("staleOrders", async () => {
      const cancelled = await orders.cancelStale(new Date(at.getTime() - settings.pendingPaymentMinutes * 60_000));
      for (const id of cancelled) await inventory.release(id);
      return cancelled;
    });
    await step("expiredHolds", () => inventory.sweepExpired(at));
    await step("marketplaces", async () => {
      const out: Record<string, MarketplaceState> = {};
      for (const m of opts.marketplaces ?? []) out[m.id] = await syncMarketplace(m);
      return out;
    });
    await step("invoices", () => invoiceJobs(settings));
    await store.put(JOBS, "cron", { lastRunAt: at.toISOString() });
    return result;
  }

  return { store, now, log, config, inventory, products, orders, returns, refunder, invoices, syncMarketplace, jobState, runCron, opts };
}

export type CommerceServices = ReturnType<typeof createServices>;
