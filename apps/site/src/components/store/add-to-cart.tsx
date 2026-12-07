"use client";
import * as React from "react";
import Link from "next/link";
import { Alert, Button } from "@vamos-ui/react";
import { formatMoney } from "@vamos-ui/react/commerce";
import { useCart } from "@vamos-ui/react/commerce/cart";
import type { StorefrontProduct } from "@/lib/server/storefront";
import { fill, storeMessages } from "@/lib/store-messages";

/** Option pickers (one radio group per axis), stock state, quantity and "Add to cart". */
export function AddToCart({ product, locale }: { product: StorefrontProduct; locale: string }) {
  const t = storeMessages(locale);
  const cart = useCart();
  const first = product.variants.find((v) => v.sellable) ?? product.variants[0];
  const [picked, setPicked] = React.useState<Record<string, string>>(first?.options ?? {});
  const [qty, setQty] = React.useState(1);
  const [added, setAdded] = React.useState(false);
  const variant = product.variants.length ? product.variants.find((v) => product.options.every((o) => v.options[o.name] === picked[o.name])) : undefined;
  const price = variant?.price ?? product.price;
  const compareAt = variant?.compareAtPrice ?? (product.variants.length ? undefined : product.compareAtPrice);
  const sellable = product.variants.length ? !!variant?.sellable : product.sellable;
  const available = product.variants.length ? (variant?.available ?? 0) : product.available;
  const money = (n: number) => formatMoney(n, product.currency, locale.startsWith("tr") ? "tr-TR" : "en-US", "narrowSymbol");
  const maxQty = Math.max(1, Math.min(available, 10));

  return (
    <form
      className="mt-6 flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!sellable) return;
        cart.add(product.id, { ...(variant ? { variantId: variant.id } : {}), qty });
        setAdded(true);
      }}
    >
      <p className="flex items-baseline gap-3 text-h3 font-semibold" data-testid="product-price">
        {money(price)}
        {compareAt && compareAt > price ? <s className="text-body font-normal text-fg-muted">{money(compareAt)}</s> : null}
      </p>
      {product.options.map((o) => (
        <fieldset key={o.name} className="flex flex-col gap-2">
          <legend className="mb-2 text-small font-medium">{fill(t.choose, { name: o.name })}</legend>
          <div className="flex flex-wrap gap-2">
            {o.values.map((val) => {
              const v = product.variants.find((x) => x.options[o.name] === val && product.options.every((p) => p.name === o.name || x.options[p.name] === picked[p.name]));
              const id = `opt-${o.name}-${val}`.replace(/\W+/g, "-");
              return (
                <label key={val} htmlFor={id} className="relative cursor-pointer rounded-ui border border-field-border bg-field px-3.5 py-2 text-small has-checked:border-fg has-checked:bg-selected has-focus-visible:ring-2 has-focus-visible:ring-ring">
                  <input
                    id={id}
                    type="radio"
                    name={o.name}
                    value={val}
                    className="sr-only"
                    checked={picked[o.name] === val}
                    onChange={() => {
                      setPicked((p) => ({ ...p, [o.name]: val }));
                      setAdded(false);
                      setQty(1);
                    }}
                  />
                  {val}
                  {v && !v.sellable ? <span className="ml-1.5 text-fg-muted">· {t.soldOut}</span> : null}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      <p className="text-small" data-testid="stock-state" aria-live="polite">
        {!sellable ? <span className="font-medium text-danger">{t.soldOut}</span> : available <= 5 ? <span className="text-warning">{fill(t.lowStock, { n: available })}</span> : <span className="text-success">{t.inStock}</span>}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5 text-small font-medium">
          {t.quantity}
          <select className="h-10 rounded-ui border border-field-border bg-field px-3 text-body" value={qty} onChange={(e) => setQty(Number(e.target.value))} disabled={!sellable}>
            {Array.from({ length: maxQty }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="primary" size="lg" disabled={!sellable}>
          {sellable ? t.addToCart : t.soldOut}
        </Button>
      </div>
      {added ? (
        <Alert tone="success" live="polite" title={t.added} actions={<Link className="font-medium underline underline-offset-4" href="/cart">{t.viewCart} ({cart.count})</Link>} />
      ) : null}
    </form>
  );
}
