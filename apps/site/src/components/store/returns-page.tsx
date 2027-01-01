"use client";
import * as React from "react";
import { Alert, Button, Field, NativeSelect, Textarea } from "@vamos-ui/react";
import type { PublicOrderView } from "@vamos-ui/react/commerce/server";
import { fill, storeMessages } from "@/lib/store-messages";
import { OrderLookup } from "./order-lookup";

function ReturnForm({ order, email, locale }: { order: PublicOrderView; email: string; locale: string }) {
  const t = storeMessages(locale);
  const [qty, setQty] = React.useState<Record<number, number>>({});
  const [reason, setReason] = React.useState("changed-mind");
  const [note, setNote] = React.useState("");
  const [result, setResult] = React.useState<{ ok: string } | { error: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (result && "ok" in result) return <Alert tone="success" live="polite" title={fill(t.returnSent, { id: result.ok })} />;
  return (
    <form
      className="flex flex-col gap-5 rounded-ui border border-line bg-surface p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const lines = Object.entries(qty)
          .filter(([, q]) => q > 0)
          .map(([i, q]) => ({ lineIndex: Number(i), qty: q }));
        try {
          const res = await fetch("/api/returns", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ number: order.id, email, lines, reason: (t.reasons as Record<string, string>)[reason] ?? reason, note }) });
          const data = (await res.json()) as { return?: { id: string }; error?: string };
          setResult(data.return ? { ok: data.return.id } : { error: data.error ?? "network" });
        } catch {
          setResult({ error: "network" });
        }
        setBusy(false);
      }}
    >
      <h2 className="text-h3 font-semibold">{order.id}</h2>
      <ul className="flex flex-col gap-3">
        {order.quote.lines.map((l, i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {l.qty} × {l.name}
            </span>
            <label className="flex items-center gap-2 text-small">
              {t.returnQty}
              <NativeSelect size="sm" value={String(qty[i] ?? 0)} onChange={(e) => setQty((q) => ({ ...q, [i]: Number(e.target.value) }))} aria-label={`${t.returnQty}: ${l.name}`}>
                {Array.from({ length: l.qty + 1 }, (_, n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </NativeSelect>
            </label>
          </li>
        ))}
      </ul>
      <Field label={t.reason}>
        <NativeSelect value={reason} onChange={(e) => setReason(e.target.value)}>
          {Object.entries(t.reasons).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label={t.note} optional>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} />
      </Field>
      {result && "error" in result ? <Alert tone="danger" live="assertive">{t.returnErrors[result.error] ?? t.network}</Alert> : null}
      <Button type="submit" variant="primary" disabled={busy}>
        {t.sendReturn}
      </Button>
    </form>
  );
}

export function ReturnsPage({ locale }: { locale: string }) {
  const t = storeMessages(locale);
  return <OrderLookup locale={locale} submitLabel={t.load}>{(order, email) => <ReturnForm order={order} email={email} locale={locale} />}</OrderLookup>;
}
