"use client";
import * as React from "react";
import Link from "next/link";
import { Alert, Button, Checkbox, Field, Input, Textarea } from "@vamos-ui/react";
import { Container } from "@vamos-ui/react/blocks";
import { useCart } from "@vamos-ui/react/commerce/cart";
import { fill, storeMessages } from "@/lib/store-messages";
import { Totals } from "./totals";

type Name = "name" | "surname" | "email" | "phone" | "address" | "district" | "city" | "zipCode" | "terms";
const ORDER: Name[] = ["name", "surname", "email", "phone", "address", "district", "city", "zipCode", "terms"];
const REQUIRED: Name[] = ["name", "surname", "email", "phone", "address", "city"];

export function CheckoutPage({ locale, paymentsOn }: { locale: string; paymentsOn: boolean }) {
  const t = storeMessages(locale);
  const cart = useCart();
  const formRef = React.useRef<HTMLFormElement>(null);
  const [errors, setErrors] = React.useState<Partial<Record<Name, string>>>({});
  const [failure, setFailure] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [back, setBack] = React.useState<{ paid: string } | { failed: true } | null>(null);

  React.useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const order = q.get("order")?.trim().slice(0, 64);
    if (q.get("payment") === "failed") setBack({ failed: true });
    else if (order) setBack({ paid: order });
  }, []);
  const cleared = React.useRef(false);
  React.useEffect(() => {
    if (back && "paid" in back && cart.ready && !cleared.current) {
      cleared.current = true;
      cart.clear();
    }
  }, [back, cart]);

  if (back && "paid" in back)
    return (
      <Container className="py-10">
        <Alert tone="success" title={t.paidTitle} actions={<Link className="font-medium underline underline-offset-4" href={`/order?number=${encodeURIComponent(back.paid)}`}>{t.trackIt}</Link>}>
          <p data-testid="order-number">{fill(t.paidText, { order: back.paid })}</p>
        </Alert>
      </Container>
    );
  if (!cart.ready) return <Container className="py-10" aria-busy="true" />;
  if (!cart.quote)
    return (
      <Container className="py-10">
        <p className="text-fg-muted">{t.cartEmpty}</p>
        <Link href="/shop" className="mt-4 inline-block font-medium underline underline-offset-4">
          {t.continueShopping}
        </Link>
      </Container>
    );

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFailure(null);
    const d = new FormData(e.currentTarget);
    const v = (k: string) => String(d.get(k) ?? "").trim();
    const next: Partial<Record<Name, string>> = {};
    for (const k of REQUIRED) if (!v(k)) next[k] = t.required;
    if (!d.get("terms")) next.terms = t.acceptTerms;
    setErrors(next);
    const first = ORDER.find((k) => next[k]);
    if (first) {
      setFailure(t.fixFields);
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setBusy(true);
    const r = await cart.checkout({
      buyer: { name: v("name"), surname: v("surname"), email: v("email"), phone: v("phone"), address: v("address"), city: v("city"), ...(v("district") ? { district: v("district") } : {}), ...(v("zipCode") ? { zipCode: v("zipCode") } : {}) },
      ...(v("note") ? { note: v("note") } : {}),
      locale: locale.startsWith("tr") ? "tr" : "en",
    });
    if (r.ok) return; // the browser is on its way to the payment page
    setBusy(false);
    if (r.error === "invalid-buyer") {
      const e2: Partial<Record<Name, string>> = {};
      for (const f of r.fields) if ((ORDER as string[]).includes(f)) e2[f as Name] = t.fixFields;
      setErrors(e2);
      setFailure(t.fixFields);
    } else if (r.error === "out-of-stock") setFailure(t.outOfStock);
    else if (r.error === "invalid-cart") setFailure(t.cartChanged);
    else if (r.error === "payment-unavailable") setFailure(t.unavailable);
    else setFailure(t.network);
  };

  const field = (name: Name, label: string, props: Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> = {}) => (
    <Field label={label} error={errors[name]} required={REQUIRED.includes(name)} optional={!REQUIRED.includes(name)}>
      <Input name={name} {...props} />
    </Field>
  );

  return (
    <Container className="@container pb-16">
      <div className="grid gap-10 @3xl:grid-cols-[1fr_20rem]">
        <form ref={formRef} noValidate onSubmit={submit} className="flex flex-col gap-5" aria-describedby={failure ? "checkout-failure" : undefined}>
          {back && "failed" in back ? <Alert tone="danger" title={t.failedTitle}>{t.failedText}</Alert> : null}
          {!paymentsOn ? <Alert tone="warning">{t.unavailable}</Alert> : null}
          <h2 className="text-h3 font-semibold">{t.contact}</h2>
          <div className="grid gap-4 @lg:grid-cols-2">
            {field("name", t.firstName, { autoComplete: "given-name" })}
            {field("surname", t.lastName, { autoComplete: "family-name" })}
            {field("email", t.email, { type: "email", autoComplete: "email" })}
            {field("phone", t.phone, { type: "tel", autoComplete: "tel" })}
          </div>
          {field("address", t.address, { autoComplete: "street-address" })}
          <div className="grid gap-4 @lg:grid-cols-3">
            {field("district", t.district, { autoComplete: "address-level3" })}
            {field("city", t.city, { autoComplete: "address-level2" })}
            {field("zipCode", t.zip, { autoComplete: "postal-code", inputMode: "numeric" })}
          </div>
          <Field label={t.note} optional>
            <Textarea name="note" rows={2} maxLength={500} />
          </Field>
          <Field label={t.terms} orientation="horizontal" error={errors.terms}>
            <Checkbox name="terms" value="yes" />
          </Field>
          {failure ? (
            <Alert id="checkout-failure" tone="danger" live="assertive">
              {failure}
            </Alert>
          ) : null}
          <div className="flex flex-col gap-2">
            <Button type="submit" variant="primary" size="lg" disabled={busy || !paymentsOn}>
              {busy ? t.paying : t.pay}
            </Button>
            <p className="text-small text-fg-muted">{t.payNote}</p>
          </div>
        </form>
        <aside className="h-fit rounded-ui border border-line bg-surface p-5" aria-label={t.summary}>
          <h2 className="mb-4 font-semibold">{t.summary}</h2>
          <ul className="mb-4 flex flex-col gap-2 text-small">
            {cart.quote.lines.map((l) => (
              <li key={`${l.productId}:${l.variantId ?? ""}`} className="flex justify-between gap-3">
                <span>
                  {l.qty} × {l.name}
                </span>
              </li>
            ))}
          </ul>
          <Totals quote={cart.quote} locale={locale} />
        </aside>
      </div>
    </Container>
  );
}
