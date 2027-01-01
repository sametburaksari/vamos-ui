"use client";
import * as React from "react";
import Link from "next/link";
import { Button, Input } from "@vamos-ui/react";
import { Container } from "@vamos-ui/react/blocks";
import { useCart } from "@vamos-ui/react/commerce/cart";
import { storeMessages } from "@/lib/store-messages";
import { moneyIn, Totals } from "./totals";

export function CartPage({ locale }: { locale: string }) {
  const t = storeMessages(locale);
  const cart = useCart();
  const [code, setCode] = React.useState(cart.coupon ?? "");
  const money = moneyIn(locale);
  if (!cart.ready) return <Container className="py-10" aria-busy="true" />;
  if (!cart.lines.length || !cart.quote)
    return (
      <Container className="py-10">
        <p className="text-fg-muted">{t.cartEmpty}</p>
        <Link href="/shop" className="mt-4 inline-block font-medium underline underline-offset-4">
          {t.continueShopping}
        </Link>
      </Container>
    );
  const q = cart.quote;
  return (
    <Container className="@container pb-16">
      <div className="grid gap-10 @3xl:grid-cols-[1fr_20rem]">
        <ul className="divide-y divide-line border-y border-line" aria-label={t.cartTitle}>
          {q.lines.map((l) => (
            <li key={`${l.productId}:${l.variantId ?? ""}`} className="flex flex-wrap items-center gap-4 py-4" data-testid="cart-line">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{l.name}</p>
                <p className="text-small text-fg-muted tabular-nums">{money(l.unit, q.currency)}</p>
              </div>
              <label className="flex items-center gap-2 text-small">
                <span className="sr-only">
                  {t.quantity}: {l.name}
                </span>
                <select className="h-9 rounded-ui border border-field-border bg-field px-2" value={l.qty} onChange={(e) => cart.setQty(l.productId, l.variantId, Number(e.target.value))}>
                  {Array.from({ length: Math.max(10, l.qty) }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <p className="w-24 text-right font-medium tabular-nums">{money(l.total, q.currency)}</p>
              <Button variant="ghost" size="sm" onClick={() => cart.remove(l.productId, l.variantId)} aria-label={`${t.remove}: ${l.name}`}>
                {t.remove}
              </Button>
            </li>
          ))}
        </ul>
        <aside className="flex h-fit flex-col gap-5 rounded-ui border border-line bg-surface p-5" aria-label={t.summary}>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim()) cart.applyCoupon(code);
              else cart.removeCoupon();
            }}
          >
            <label className="flex flex-1 flex-col gap-1.5 text-small font-medium">
              {t.coupon}
              <Input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
            </label>
            <Button type="submit" variant="secondary">
              {t.apply}
            </Button>
          </form>
          <Totals quote={q} locale={locale} />
          <Link href="/checkout" className="inline-flex h-12 items-center justify-center rounded-control bg-accent px-6 font-semibold text-accent-fg">
            {t.toCheckout}
          </Link>
        </aside>
      </div>
    </Container>
  );
}
