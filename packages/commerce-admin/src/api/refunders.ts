/**
 * Payment refunders: how the store admin sends money back through the provider that took it.
 * `commerceAdmin({ refunders: [iyzicoRefunder(...), paytrRefunder(...)] })` picks the refunder whose
 * `provider` matches the order's `payment.provider`. Credentials stay in the site's environment and
 * live only inside the client objects passed here; nothing about them is stored or sent to the UI.
 * React-free, Web-standard APIs.
 *
 * ```ts
 * const iyzico = createIyzicoClient({ apiKey: env.IYZICO_API_KEY, secretKey: env.IYZICO_SECRET_KEY, mode: "live" });
 * commerceAdmin({ refunders: [iyzicoRefunder(iyzico), paytrRefunder({ merchantId: env.PAYTR_ID, merchantKey: env.PAYTR_KEY, merchantSalt: env.PAYTR_SALT })] });
 * ```
 *
 * Live calls were not made while building this (no sandbox keys); the request formats are the ones
 * in `@vamos-ui/react/payments`, which are unit-tested against the providers' documented rules.
 */
import { toDecimal } from "@vamos-ui/react/commerce";
import type { StoredOrder } from "@vamos-ui/react/commerce/server";
import { createPaytrRefund, type IyzicoClient, type PaytrConfig } from "@vamos-ui/react/payments";

export interface RefundOutcome {
  ok: boolean;
  /** Provider reference shown on the order (refund / cancel id). */
  ref?: string;
  /** Provider message when `ok` is false (shown to the merchant as is). */
  error?: string;
}

export interface PaymentRefunder {
  /** Matches `StoredOrder.payment.provider` ("iyzico", "paytr", …). */
  readonly provider: string;
  /** Sends `amount` (minor units) back. `reference` is unique per refund (idempotency on the provider side where supported). */
  refund(input: { order: StoredOrder; amount: number; reason?: string; reference: string }): Promise<RefundOutcome>;
  /** Voids the whole payment (same day, before settlement). Optional. */
  cancel?(input: { order: StoredOrder; reason?: string }): Promise<RefundOutcome>;
}

/** iyzico: refund v2 by payment id; `cancel` voids the payment on the day it was taken. */
export function iyzicoRefunder(client: Pick<IyzicoClient, "refundV2" | "cancel">, opts: { ip?: string } = {}): PaymentRefunder {
  const currency = (o: StoredOrder) => o.quote.currency as "TRY";
  return {
    provider: "iyzico",
    async refund({ order, amount, reference }) {
      const paymentId = order.payment?.paymentId;
      if (!paymentId) return { ok: false, error: "The order has no iyzico payment id." };
      const r = await client.refundV2({ paymentId, price: toDecimal(amount), currency: currency(order), conversationId: reference, locale: order.locale, ...(opts.ip ? { ip: opts.ip } : {}) });
      return r.ok ? { ok: true, ref: String(r.paymentTransactionId ?? r.paymentId ?? reference) } : { ok: false, error: r.errorMessage ?? r.errorCode ?? "iyzico refused the refund." };
    },
    async cancel({ order, reason }) {
      const paymentId = order.payment?.paymentId;
      if (!paymentId) return { ok: false, error: "The order has no iyzico payment id." };
      const r = await client.cancel({ paymentId, conversationId: order.id, locale: order.locale, reason: "buyer_request", ...(reason ? { description: reason.slice(0, 200) } : {}), ...(opts.ip ? { ip: opts.ip } : {}) });
      return r.ok ? { ok: true, ref: String(r.paymentId ?? paymentId) } : { ok: false, error: r.errorMessage ?? r.errorCode ?? "iyzico refused the cancel." };
    },
  };
}

/** PayTR: `/odeme/iade` by merchant order id; partial refunds get their own reference number. */
export function paytrRefunder(config: PaytrConfig & { refundUrl?: string }): PaymentRefunder {
  return {
    provider: "paytr",
    async refund({ order, amount, reference }) {
      const referenceNo = reference.replace(/[^A-Za-z0-9]/g, "").slice(0, 64);
      const r = await createPaytrRefund(config, { merchantOid: order.id.replace(/[^A-Za-z0-9]/g, ""), amount: toDecimal(amount), ...(referenceNo ? { referenceNo } : {}) });
      return r.ok ? { ok: true, ref: r.referenceNo ?? referenceNo } : { ok: false, error: r.errMsg ?? r.errNo ?? "PayTR refused the refund." };
    },
  };
}
