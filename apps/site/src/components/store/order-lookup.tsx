"use client";
import * as React from "react";
import { Alert, Badge, Button, Field, Input } from "@vamos-ui/react";
import type { PublicOrderView } from "@vamos-ui/react/commerce/server";
import { storeMessages } from "@/lib/store-messages";
import { moneyIn } from "./totals";

export async function fetchOrder(number: string, email: string): Promise<PublicOrderView | "not-found" | "error"> {
  try {
    const res = await fetch("/api/order", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ number, email }) });
    if (res.status === 404) return "not-found";
    if (!res.ok) return "error";
    return ((await res.json()) as { order: PublicOrderView }).order;
  } catch {
    return "error";
  }
}

/** Order number + email form; `children` gets the order once found. */
export function OrderLookup({ locale, submitLabel, children }: { locale: string; submitLabel: string; children: (order: PublicOrderView, email: string) => React.ReactNode }) {
  const t = storeMessages(locale);
  const [number, setNumber] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [state, setState] = React.useState<{ order: PublicOrderView; email: string } | "not-found" | "error" | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    const n = new URLSearchParams(window.location.search).get("number");
    if (n) setNumber(n.slice(0, 64));
  }, []);
  return (
    <div className="flex flex-col gap-6">
      <form
        className="grid gap-4 @lg:grid-cols-[1fr_1fr_auto] @lg:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await fetchOrder(number.trim(), email.trim());
          setBusy(false);
          setState(typeof r === "string" ? r : { order: r, email: email.trim() });
        }}
      >
        <Field label={t.orderNumber} required>
          <Input name="number" value={number} onChange={(e) => setNumber(e.target.value)} autoComplete="off" required />
        </Field>
        <Field label={t.email} required>
          <Input name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </Field>
        <Button type="submit" variant="primary" disabled={busy}>
          {submitLabel}
        </Button>
      </form>
      {state === "not-found" ? <Alert tone="warning" live="polite">{t.notFound}</Alert> : null}
      {state === "error" ? <Alert tone="danger" live="assertive">{t.network}</Alert> : null}
      {state && typeof state === "object" ? children(state.order, state.email) : null}
    </div>
  );
}

export function OrderView({ order, locale }: { order: PublicOrderView; locale: string }) {
  const t = storeMessages(locale);
  const m = (n: number) => moneyIn(locale)(n, order.quote.currency);
  const date = (s: string) => new Intl.DateTimeFormat(locale.startsWith("tr") ? "tr-TR" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(s));
  return (
    <section className="flex flex-col gap-5 rounded-ui border border-line bg-surface p-5" aria-label={order.id}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-h3 font-semibold">{order.id}</h2>
        <Badge data-testid="order-status">{t.statuses[order.status] ?? order.status}</Badge>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-small">
        <dt className="text-fg-muted">{t.placed}</dt>
        <dd>{date(order.createdAt)}</dd>
        <dt className="text-fg-muted">{t.total}</dt>
        <dd className="tabular-nums">{m(order.quote.total)}</dd>
        {order.refunded ? (
          <>
            <dt className="text-fg-muted">{t.refunded}</dt>
            <dd className="tabular-nums" data-testid="order-refunded">
              {m(order.refunded)}
            </dd>
          </>
        ) : null}
        {order.tracking ? (
          <>
            <dt className="text-fg-muted">{t.tracking}</dt>
            <dd data-testid="order-tracking">
              {order.tracking.carrier} · {order.tracking.number}
              {order.tracking.url ? (
                <>
                  {" · "}
                  <a href={order.tracking.url} className="font-medium underline underline-offset-4" target="_blank" rel="noopener noreferrer">
                    {t.trackLink}
                  </a>
                </>
              ) : null}
            </dd>
          </>
        ) : null}
      </dl>
      <ul className="divide-y divide-line border-y border-line text-small">
        {order.quote.lines.map((l, i) => (
          <li key={i} className="flex justify-between gap-3 py-2">
            <span>
              {l.qty} × {l.name}
            </span>
            <span className="tabular-nums">{m(l.total - l.discount)}</span>
          </li>
        ))}
      </ul>
      <div>
        <h3 className="mb-2 font-medium">{t.history}</h3>
        <ol className="flex flex-col gap-1 text-small text-fg-muted">
          {order.timeline
            .filter((e) => e.to)
            .map((e, i) => (
              <li key={i}>
                {date(e.at)} — {t.statuses[e.to!] ?? e.to}
              </li>
            ))}
        </ol>
      </div>
    </section>
  );
}
