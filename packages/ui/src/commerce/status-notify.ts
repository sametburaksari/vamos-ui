/**
 * Buyer emails for order status changes and returns, Turkish and English, plain text plus a simple
 * HTML version. Wire it to the order and return repositories' `onEvent` hooks; sending goes
 * through any transport (`resendStatusNotifier` uses the Resend HTTP API like `resendNotifier`).
 *
 * ```ts
 * const mail = resendStatusNotifier({ apiKey: env.RESEND_API_KEY, from: "Shop <orders@example.com>", to: "orders@example.com", siteName: "Example Shop", trackUrl: (o) => `https://example.com/order/track?n=${o.id}` });
 * const orders = createOrderRepo(store, { onEvent: mail.orders });
 * const returns = createReturnRepo(store, { orders, onEvent: mail.returns });
 * ```
 *
 * Messages exist for: paid, shipped (with the tracking link), delivered, cancelled, refunded
 * (full or partial, with the amount), return requested / approved / rejected / received. Other
 * events send nothing. The language is the order's `locale`.
 */
import type { OrderChange, StoredOrder } from "./orders";
import type { ReturnRequest } from "./returns";
import { formatMoney } from "./pricing";
import { getCarrier } from "./carriers";

export type StatusMessageKind = "paid" | "shipped" | "delivered" | "cancelled" | "refunded" | "return_requested" | "return_approved" | "return_rejected" | "return_received";

export interface StatusMessage {
  kind: StatusMessageKind;
  to: string;
  subject: string;
  text: string;
  html: string;
}

type Lang = "tr" | "en";

const T: Record<Lang, { hello: (n: string) => string; order: string; track: string; view: string; reply: string; amount: string } & Record<StatusMessageKind, { subject: string; body: string }>> = {
  tr: {
    hello: (n) => `Merhaba ${n},`,
    order: "Sipariş",
    track: "Kargo takip",
    view: "Siparişinizi görüntüleyin",
    reply: "Sorunuz olursa bu e-postayı yanıtlayabilirsiniz.",
    amount: "Tutar",
    paid: { subject: "Siparişiniz alındı", body: "Ödemeniz alındı, siparişiniz hazırlanıyor." },
    shipped: { subject: "Siparişiniz kargoya verildi", body: "Siparişiniz kargoya verildi." },
    delivered: { subject: "Siparişiniz teslim edildi", body: "Siparişiniz teslim edildi. Bizi tercih ettiğiniz için teşekkürler." },
    cancelled: { subject: "Siparişiniz iptal edildi", body: "Siparişiniz iptal edildi. Ödeme alındıysa iadesi ayrıca bildirilecek." },
    refunded: { subject: "İadeniz yapıldı", body: "İadeniz ödeme yönteminize gönderildi. Bankanıza göre hesabınıza geçmesi birkaç iş günü sürebilir." },
    return_requested: { subject: "İade talebiniz alındı", body: "İade talebinizi aldık; inceleyip size döneceğiz." },
    return_approved: { subject: "İade talebiniz onaylandı", body: "İade talebiniz onaylandı. Ürünleri bize gönderebilirsiniz." },
    return_rejected: { subject: "İade talebiniz hakkında", body: "İade talebinizi bu kez kabul edemedik." },
    return_received: { subject: "İade ettiğiniz ürünler ulaştı", body: "İade ettiğiniz ürünler bize ulaştı; para iadeniz başlatılıyor." },
  },
  en: {
    hello: (n) => `Hello ${n},`,
    order: "Order",
    track: "Track your parcel",
    view: "View your order",
    reply: "Reply to this email if you have a question.",
    amount: "Amount",
    paid: { subject: "We have your order", body: "Your payment went through and we are preparing your order." },
    shipped: { subject: "Your order has shipped", body: "Your order is on its way." },
    delivered: { subject: "Your order was delivered", body: "Your order was delivered. Thank you for shopping with us." },
    cancelled: { subject: "Your order was cancelled", body: "Your order was cancelled. If you were charged, we will confirm the refund separately." },
    refunded: { subject: "Your refund is on its way", body: "We sent your refund to your payment method. Depending on your bank it can take a few business days to appear." },
    return_requested: { subject: "We received your return request", body: "We received your return request and will get back to you." },
    return_approved: { subject: "Your return was approved", body: "Your return was approved. You can send the items back to us." },
    return_rejected: { subject: "About your return request", body: "We could not accept your return request this time." },
    return_received: { subject: "We received your returned items", body: "Your returned items arrived; we are starting your refund." },
  },
};

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface StatusMessageOptions {
  siteName?: string;
  /** Link to the public order page. */
  trackUrl?: (order: StoredOrder) => string | undefined;
  /** Free text from the merchant (e.g. why a return was rejected). */
  message?: string;
  /** Refund amount to show, minor units (default the last refund). */
  amount?: number;
}

/** Builds the buyer email for a kind of change. */
export function orderStatusMessage(kind: StatusMessageKind, order: StoredOrder, opts: StatusMessageOptions = {}): StatusMessage {
  const lang: Lang = order.locale === "en" ? "en" : "tr";
  const t = T[lang];
  const fmt = (m: number) => formatMoney(m, order.quote.currency, lang === "tr" ? "tr-TR" : "en-GB");
  const lines: string[] = [t.hello(order.buyer.name), "", t[kind].body];
  const links: [string, string][] = [];
  if (opts.message) lines.push("", opts.message);
  lines.push("", `${t.order}: ${order.id}`);
  if (kind === "shipped" && order.tracking) {
    const carrier = getCarrier(order.tracking.carrier)?.name ?? order.tracking.carrier;
    lines.push(`${carrier}: ${order.tracking.number}`);
    if (order.tracking.url) links.push([t.track, order.tracking.url]);
  }
  if (kind === "refunded") {
    const amount = opts.amount ?? order.refunds[order.refunds.length - 1]?.amount;
    if (amount) lines.push(`${t.amount}: ${fmt(amount)}`);
  }
  const page = opts.trackUrl?.(order);
  if (page) links.push([t.view, page]);
  const text = [...lines, ...links.map(([label, url]) => `${label}: ${url}`), "", t.reply].join("\n");
  const html = [
    `<div style="font:15px/1.6 system-ui,sans-serif;max-width:560px">`,
    ...lines.map((l) => (l ? `<p style="margin:0 0 8px">${escapeHtml(l)}</p>` : "")),
    ...links.map(([label, url]) => `<p style="margin:0 0 8px"><a href="${escapeHtml(url)}">${escapeHtml(label)}</a></p>`),
    `<p style="margin:16px 0 0">${escapeHtml(t.reply)}</p>`,
    `</div>`,
  ].join("");
  const site = opts.siteName ? `${opts.siteName} · ` : "";
  return { kind, to: order.buyer.email, subject: `${site}${t[kind].subject} · ${order.id}`, text, html };
}

/** The message kind for an order repository event, or null (notes, tracking-only edits …). */
export function kindForOrderEvent(change: OrderChange): StatusMessageKind | null {
  const e = change.event;
  if (e.type !== "status" || !e.to) return null;
  // Back to delivered after a rejected return: the return email says it.
  if (e.to === "delivered" && e.from === "return_requested") return null;
  if (e.to === "paid" || e.to === "shipped" || e.to === "delivered" || e.to === "cancelled") return e.to;
  if (e.to === "refunded" || e.to === "partially_refunded") return "refunded";
  return null; // return_requested / returned are told by the return events
}

export function kindForReturn(ret: ReturnRequest): StatusMessageKind | null {
  return ret.status === "requested" ? "return_requested" : ret.status === "approved" ? "return_approved" : ret.status === "rejected" ? "return_rejected" : ret.status === "received" ? "return_received" : null;
}

export type SendMail = (mail: { to: string; subject: string; text: string; html: string; replyTo?: string }) => Promise<void>;

/**
 * Hooks for `createOrderRepo({ onEvent })` and `createReturnRepo({ onEvent })` over any mail
 * transport. A paid order created straight from a payment also emits "paid"; skip it with
 * `skip: ["paid"]` when `resendNotifier` already sends the receipt.
 */
export function statusNotifier(send: SendMail, opts: StatusMessageOptions & { replyTo?: string; skip?: StatusMessageKind[] } = {}) {
  const skip = new Set(opts.skip ?? []);
  const deliver = async (kind: StatusMessageKind | null, order: StoredOrder, message?: string) => {
    if (!kind || skip.has(kind)) return;
    const m = orderStatusMessage(kind, order, { ...opts, ...(message ? { message } : {}) });
    await send({ to: m.to, subject: m.subject, text: m.text, html: m.html, ...(opts.replyTo ? { replyTo: opts.replyTo } : {}) });
  };
  return {
    orders: async (change: OrderChange) => {
      // A paid order stored straight from the payment has a "created" event with to=paid.
      const kind = change.event.type === "created" && change.event.to === "paid" ? "paid" : kindForOrderEvent(change);
      await deliver(kind, change.order);
    },
    returns: async (ret: ReturnRequest, order: StoredOrder) => {
      const last = ret.history[ret.history.length - 1];
      await deliver(kindForReturn(ret), order, ret.status === "rejected" ? last?.message : undefined);
    },
  };
}

export interface ResendStatusNotifierOptions extends StatusMessageOptions {
  apiKey: string;
  from: string;
  /** The business address, used as reply-to. */
  to?: string;
  skip?: StatusMessageKind[];
  fetch?: typeof fetch;
}

/** `statusNotifier` over the Resend HTTP API. */
export function resendStatusNotifier(opts: ResendStatusNotifierOptions) {
  const f = opts.fetch ?? fetch;
  const send: SendMail = async (m) => {
    const res = await f("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: opts.from, to: m.to, subject: m.subject, text: m.text, html: m.html, ...(m.replyTo ? { reply_to: m.replyTo } : {}) }),
    });
    if (!res.ok) throw new Error(`Resend answered ${res.status}`);
  };
  return statusNotifier(send, { ...opts, ...(opts.to ? { replyTo: opts.to } : {}) });
}
