"use client";
import { formatMoney, type Quote } from "@vamos-ui/react/commerce";
import { storeMessages } from "@/lib/store-messages";

export const moneyIn = (locale: string) => (n: number, currency: string) => formatMoney(n, currency, locale.startsWith("tr") ? "tr-TR" : "en-US", "narrowSymbol");

export function Totals({ quote, locale }: { quote: Quote; locale: string }) {
  const t = storeMessages(locale);
  const m = (n: number) => moneyIn(locale)(n, quote.currency);
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-small">
      <dt className="text-fg-muted">{t.subtotal}</dt>
      <dd className="text-right tabular-nums">{m(quote.subtotal)}</dd>
      {quote.discount ? (
        <>
          <dt className="text-fg-muted">
            {t.discount}
            {quote.coupon ? ` (${quote.coupon.code})` : ""}
          </dt>
          <dd className="text-right tabular-nums">−{m(quote.discount)}</dd>
        </>
      ) : null}
      {quote.physical ? (
        <>
          <dt className="text-fg-muted">{quote.shippingLabel || t.shipping}</dt>
          <dd className="text-right tabular-nums">{quote.shipping ? m(quote.shipping) : t.free}</dd>
        </>
      ) : null}
      <dt className="border-t border-line pt-2 font-semibold">{t.total}</dt>
      <dd className="border-t border-line pt-2 text-right font-semibold tabular-nums" data-testid="cart-total">
        {m(quote.total)}
      </dd>
      <dt className="col-span-2 text-eyebrow text-fg-muted">
        {t.vat}: {m(quote.vat)}
      </dt>
    </dl>
  );
}
