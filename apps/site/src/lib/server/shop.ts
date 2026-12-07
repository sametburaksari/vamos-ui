// The store on the public side: repositories over the site database, the catalog the cart and the
// checkout price from, and the checkout handlers for the configured payment provider. NODE-ONLY.
import { createCheckout, createPaytrCheckout, type Catalog } from "@vamos-ui/react/commerce";
import { createServices, iyzicoRefunder, paytrRefunder, storeCatalog, type PaymentRefunder } from "@vamos-ui/commerce-admin";
import { createIyzicoClient } from "@vamos-ui/react/payments";
import { dataOrderStore } from "@vamos-ui/react/commerce/server";
import { settingsRepo } from "@vamos-ui/builder";
import { store } from "./data";
import { env, fakePayments } from "./env";
import { fakeIyzicoConfig } from "./fake-iyzico";
import { sendStatusMail } from "./mail";

export const ORDER_PATH = "/order";
export const CHECKOUT_PATH = "/checkout";

async function siteName(): Promise<string | undefined> {
  return (await settingsRepo(store()).get())?.name;
}

/** Store repositories (products, stock, orders, returns) with buyer status emails. */
export async function shop() {
  const name = await siteName();
  return createServices(store(), {
    mail: { send: sendStatusMail, ...(name ? { siteName: name } : {}), trackUrl: (o) => `${env.siteUrl() ?? ""}${ORDER_PATH}?number=${encodeURIComponent(o.id)}` },
  });
}

/** Active products as the cart/checkout catalog; sold-out SKUs are marked unavailable. */
export async function catalog(): Promise<Catalog> {
  const s = await shop();
  return storeCatalog(store(), { inventory: s.inventory });
}

export type PaymentProvider = "fake" | "iyzico" | "paytr" | null;

/** Which payment provider the checkout uses (fake only in tests; throws when fake is set in production). */
export function paymentProvider(): PaymentProvider {
  if (fakePayments()) return "fake";
  if (env.iyzico()) return "iyzico";
  if (env.paytr()) return "paytr";
  return null;
}

/** Name stored on orders paid through the fake provider (shown in the order timeline). */
export const FAKE_PROVIDER = "test payment";

/** Refunders for the store admin (the order's `payment.provider` picks one). */
export function refunders(): PaymentRefunder[] {
  let fake = false;
  try {
    fake = fakePayments();
  } catch {
    return [];
  }
  if (fake) return [{ ...iyzicoRefunder(createIyzicoClient(fakeIyzicoConfig())), provider: FAKE_PROVIDER }];
  const out: PaymentRefunder[] = [];
  const iy = env.iyzico();
  if (iy) out.push(iyzicoRefunder(createIyzicoClient(iy)));
  const pt = env.paytr();
  if (pt) out.push(paytrRefunder(pt));
  return out;
}

const unavailable = () => new Response(JSON.stringify({ error: "payment-unavailable" }), { status: 503, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function orderSecret(): string | null {
  const s = env.orderSecret();
  if (s) return s;
  // Development without .env: a per-process secret (orders in flight do not survive a restart).
  if (env.production()) return null;
  const g = globalThis as typeof globalThis & { __vamosDevOrderSecret?: string };
  g.__vamosDevOrderSecret ??= crypto.randomUUID() + crypto.randomUUID();
  return g.__vamosDevOrderSecret;
}

/**
 * The checkout handlers for this request, built with the current catalog (prices and stock come
 * from the database, never from the browser). `null` when no provider is configured.
 */
export async function checkoutHandlers() {
  let provider: PaymentProvider;
  try {
    provider = paymentProvider();
  } catch {
    return null;
  }
  const secret = orderSecret();
  if (!provider || !secret) return null;
  const s = await shop();
  const [cat, { value: settings }] = await Promise.all([storeCatalog(store(), { inventory: s.inventory }), s.config.settings()]);
  const common = { catalog: cat, inventory: s.inventory, orders: s.orders, orderPrefix: settings.orderPrefix, ...(env.siteUrl() ? { siteUrl: env.siteUrl()! } : {}) };
  if (provider === "paytr") {
    const p = createPaytrCheckout({ ...common, paytr: env.paytr()!, store: dataOrderStore(store()), okPath: CHECKOUT_PATH, failPath: CHECKOUT_PATH });
    return { provider, start: p.start, callback: p.notify };
  }
  const c = createCheckout({ ...common, iyzico: provider === "fake" ? fakeIyzicoConfig() : env.iyzico()!, orderSecret: secret, successPath: CHECKOUT_PATH, failurePath: CHECKOUT_PATH, ...(provider === "fake" ? { provider: FAKE_PROVIDER } : {}) });
  return { provider, start: c.start, callback: c.callback };
}

export { unavailable as paymentsUnavailable };
