"use client";
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import {
  ActivityTimeline,
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  DescriptionList,
  Field,
  Input,
  NativeSelect,
  PageHeader,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  type TimelineEntry,
} from "@vamos-ui/react";
import type { Meta, OrderDetail, OrderStatus, StoredOrder } from "./api";
import { AdminLink, ErrorNote, MoneyField, OrderStatusBadge, Screen, fill, useAction, useCommerce, useLoad, type CommerceUi } from "./shared";

/** Statuses set with their own action (refund, cancel, tracking, returns) rather than a plain move. */
const SPECIAL: OrderStatus[] = ["refunded", "partially_refunded", "cancelled", "return_requested", "returned", "paid"];

export function OrderDetailScreen(props: AdminScreenProps) {
  const id = props.params.id ?? "";
  const base = useCommerce(props);
  const { data, error, loading, reload, setData } = useLoad(() => base.api.order(id), [base.api, id]);
  const meta = useLoad(() => base.api.meta(), [base.api]);
  const ui = useCommerce(props, data?.order.quote.currency);
  const { t } = ui;
  const act = useAction();

  /** Applies an action's answer (the order) and refreshes the rest of the detail. */
  const after = async (p: Promise<{ order: StoredOrder; version?: number } | undefined>) => {
    const r = await p;
    if (!r) return false;
    setData((d) => (d ? { ...d, order: r.order, ...(r.version !== undefined ? { version: r.version } : {}) } : d));
    await reload();
    return true;
  };

  if (loading && !data) return <Skeleton className="h-64" />;
  if (!data) return <ErrorNote error={error} t={t} onRetry={reload} />;
  const { order } = data;
  const q = order.quote;

  return (
    <Screen>
      <PageHeader
        size="sm"
        eyebrow={<AdminLink ui={ui} to="orders" className="text-[13px] text-fg-muted hover:text-fg focus-ring rounded-ui-sm">← {t.orders.title}</AdminLink>}
        title={order.id}
        description={ui.date(order.createdAt, true)}
        meta={<OrderStatusBadge status={order.status} t={t} />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="secondary">
              <a href={ui.apiUrl(`/orders/${encodeURIComponent(order.id)}/packing-slip`)} target="_blank" rel="noopener">
                {t.order.packingSlip}
              </a>
            </Button>
            <Button asChild size="sm" variant="secondary">
              <a href={ui.apiUrl(`/orders/${encodeURIComponent(order.id)}/receipt`)} target="_blank" rel="noopener">
                {t.order.receipt}
              </a>
            </Button>
            {data.invoice && data.invoice.status !== "cancelled" ? (
              <Button asChild size="sm" variant="secondary">
                <a href={ui.apiUrl(`/orders/${encodeURIComponent(order.id)}/invoice/pdf`)} target="_blank" rel="noopener">
                  {t.order.invoicePdf}
                </a>
              </Button>
            ) : null}
          </div>
        }
      />
      <ErrorNote error={act.error ?? error} t={t} />
      <div className="grid gap-6 @4xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <div className="grid min-w-0 content-start gap-6">
          <Card>
            <CardHeader title={t.order.items} />
            <CardBody>
              <TableContainer aria-label={t.order.items}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.order.items}</TableHead>
                      <TableHead className="text-end">{t.order.qty}</TableHead>
                      <TableHead className="text-end">{t.order.unit}</TableHead>
                      <TableHead className="text-end">{t.order.lineTotal}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {q.lines.map((l, i) => (
                      <TableRow key={i}>
                        <TableCell>
                          <div className="grid">
                            <span>{l.name}</span>
                            {l.sku ? <span className="text-xs text-fg-muted">{l.sku}</span> : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-end tabular-nums">{l.qty}</TableCell>
                        <TableCell className="text-end tabular-nums">{ui.money(l.unit)}</TableCell>
                        <TableCell className="text-end tabular-nums">{ui.money(l.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TotalRow label={t.order.subtotal} value={ui.money(q.subtotal)} />
                    {q.discount ? <TotalRow label={`${t.order.discount}${q.coupon ? ` (${q.coupon.code})` : ""}`} value={`−${ui.money(q.discount)}`} /> : null}
                    <TotalRow label={`${t.order.shipping} · ${q.shippingLabel}`} value={ui.money(q.shipping)} />
                    <TotalRow label={`${t.order.total} (${t.order.vat} ${ui.money(q.vat)})`} value={ui.money(q.total)} strong />
                    {order.refunded ? <TotalRow label={t.order.refunded} value={`−${ui.money(order.refunded)}`} /> : null}
                  </TableFooter>
                </Table>
              </TableContainer>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t.order.timeline} />
            <CardBody>
              <ActivityTimeline items={timeline(order, ui)} order="desc" />
            </CardBody>
          </Card>
          <NotesCard order={order} ui={ui} busy={act.busy === "note"} onAdd={(text) => after(act.run("note", () => ui.api.addNote(order.id, text)))} />
        </div>
        <div className="grid min-w-0 content-start gap-6">
          <StatusCard data={data} ui={ui} busy={act.busy} onMove={(to) => after(act.run(`status:${to}`, () => ui.api.setStatus(order.id, to, { baseVersion: data.version })))} />
          <TrackingCard order={order} meta={meta.data} ui={ui} busy={act.busy === "tracking"} onSave={(body) => after(act.run("tracking", () => ui.api.setTracking(order.id, body)))} />
          <RefundCard data={data} ui={ui} busy={act.busy === "refund"} onRefund={(body) => after(act.run("refund", () => ui.api.refund(order.id, body)))} />
          <CustomerCard order={order} ui={ui} others={data.customerOrders} />
          <InvoiceCard data={data} meta={meta.data} ui={ui} busy={act.busy === "invoice"} onIssue={() => act.run("invoice", async () => (await ui.api.issueInvoice(order.id), await reload()))} onCancel={() => act.run("invoice", async () => (await ui.api.cancelInvoice(order.id), await reload()))} />
          <ReturnsCard data={data} ui={ui} busy={act.busy === "return"} onCreate={(body) => act.run("return", async () => (await ui.api.createReturn({ orderId: order.id, ...body }), await reload(), true))} />
          <CancelCard data={data} ui={ui} busy={act.busy === "cancel"} onCancel={(body) => after(act.run("cancel", () => ui.api.cancel(order.id, body)))} />
        </div>
      </div>
    </Screen>
  );
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <TableRow>
      <TableCell colSpan={3} className={strong ? "font-semibold" : "text-fg-muted"}>
        {label}
      </TableCell>
      <TableCell className={`text-end tabular-nums ${strong ? "font-semibold" : ""}`}>{value}</TableCell>
    </TableRow>
  );
}

function timeline(order: StoredOrder, ui: CommerceUi): TimelineEntry[] {
  const { t } = ui;
  const tone = { refund: "warning", payment: "success", tracking: "info", status: "neutral", created: "neutral", note: "neutral", return: "warning", stock: "neutral" } as const;
  return order.timeline.map((e, i) => ({
    id: `${i}`,
    at: e.at,
    tone: tone[e.type] ?? "neutral",
    title: `${t.order.events[e.type] ?? e.type}${e.to ? ` ${fill(t.order.to, { status: t.status[e.to] ?? e.to })}` : ""}`,
    ...(e.type === "refund" && e.message && /^\d+$/.test(e.message) ? { body: ui.money(Number(e.message)) } : e.message ? { body: e.message } : {}),
    ...(e.by ? { actor: e.by } : {}),
  }));
}

function NotesCard({ order, ui, busy, onAdd }: { order: StoredOrder; ui: CommerceUi; busy: boolean; onAdd: (text: string) => Promise<boolean> }) {
  const { t } = ui;
  const [text, setText] = React.useState("");
  return (
    <Card>
      <CardHeader title={t.order.notes} />
      <CardBody className="grid gap-4">
        {order.notes.length ? (
          <ul className="grid gap-3 text-sm">
            {order.notes.map((n) => (
              <li key={n.id} className="grid gap-0.5">
                <span className="whitespace-pre-wrap">{n.text}</span>
                <span className="text-xs text-fg-muted">
                  {n.by ? `${n.by} · ` : ""}
                  {ui.date(n.at, true)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {order.note ? (
          <Alert tone="info" title={t.order.buyerNote}>
            {order.note}
          </Alert>
        ) : null}
        <form
          className="grid gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (text.trim() && (await onAdd(text.trim()))) setText("");
          }}
        >
          <Field label={t.order.addNote}>
            <Textarea rows={2} value={text} placeholder={t.order.notePlaceholder} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div>
            <Button type="submit" size="sm" loading={busy} disabled={!text.trim()}>
              {t.order.addNote}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function StatusCard({ data, ui, busy, onMove }: { data: OrderDetail; ui: CommerceUi; busy: string | null; onMove: (to: OrderStatus) => void }) {
  const { t } = ui;
  const moves = data.transitions.filter((s) => !SPECIAL.includes(s));
  if (!moves.length) return null;
  return (
    <Card>
      <CardHeader title={t.order.actions} />
      <CardBody className="flex flex-wrap gap-2">
        {moves.map((to, i) => (
          <Button key={to} variant={i === 0 ? "primary" : "secondary"} loading={busy === `status:${to}`} onClick={() => onMove(to)}>
            {fill(t.order.moveTo, { status: t.status[to] })}
          </Button>
        ))}
      </CardBody>
    </Card>
  );
}

function TrackingCard({ order, meta, ui, busy, onSave }: { order: StoredOrder; meta: Meta | undefined; ui: CommerceUi; busy: boolean; onSave: (b: { carrier: string; number?: string; markShipped?: boolean }) => Promise<boolean> }) {
  const { t } = ui;
  const carriers = meta?.carriers ?? [];
  const [carrier, setCarrier] = React.useState(order.tracking?.carrier ?? "");
  const [number, setNumber] = React.useState(order.tracking?.number ?? "");
  const [markShipped, setMarkShipped] = React.useState(true);
  React.useEffect(() => {
    if (!carrier && carriers.length) setCarrier(meta?.defaultCarrier ?? carriers[0]!.id);
  }, [carrier, carriers, meta?.defaultCarrier]);
  const canShip = !["pending_payment", "cancelled", "refunded"].includes(order.status);
  const api = carriers.find((c) => c.id === carrier)?.api;
  if (!canShip && !order.tracking) return null;
  return (
    <Card>
      <CardHeader title={t.order.tracking} />
      <CardBody className="grid gap-3">
        {order.tracking ? (
          <p className="text-sm">
            {carriers.find((c) => c.id === order.tracking!.carrier)?.name ?? order.tracking.carrier} · <span className="tabular-nums">{order.tracking.number}</span>
            {order.tracking.url ? (
              <>
                {" · "}
                <a className="text-accent-ink underline-offset-4 hover:underline" href={order.tracking.url} target="_blank" rel="noopener noreferrer">
                  {t.order.trackLink}
                </a>
              </>
            ) : null}
          </p>
        ) : null}
        {canShip ? (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void onSave({ carrier, ...(number.trim() ? { number: number.trim() } : {}), ...(markShipped ? {} : { markShipped: false }) });
            }}
          >
            <Field label={t.order.carrier}>
              <NativeSelect value={carrier} onChange={(e) => setCarrier(e.target.value)} items={carriers.map((c) => ({ value: c.id, label: c.name }))} />
            </Field>
            <Field label={t.order.trackingNumber} hint={api ? t.order.trackingHint : undefined} required={!api}>
              <Input value={number} onChange={(e) => setNumber(e.target.value)} autoComplete="off" />
            </Field>
            {order.status !== "shipped" ? <Checkbox label={t.order.markShipped} checked={markShipped} onCheckedChange={(v) => setMarkShipped(v === true)} /> : null}
            <div>
              <Button type="submit" size="sm" loading={busy} disabled={!carrier || (!api && !number.trim())}>
                {t.order.saveTracking}
              </Button>
            </div>
          </form>
        ) : null}
      </CardBody>
    </Card>
  );
}

const PAID: OrderStatus[] = ["paid", "processing", "shipped", "delivered", "return_requested", "returned", "partially_refunded"];

function RefundCard({ data, ui, busy, onRefund }: { data: OrderDetail; ui: CommerceUi; busy: boolean; onRefund: (b: { amount: number; reason?: string; manual?: boolean }) => Promise<boolean> }) {
  const { t } = ui;
  const [amount, setAmount] = React.useState<number | undefined>(undefined);
  const [reason, setReason] = React.useState("");
  const [manual, setManual] = React.useState(!data.refund.available);
  if (!PAID.includes(data.order.status) || data.refundable <= 0) return null;
  const valid = amount !== undefined && amount > 0 && amount <= data.refundable;
  return (
    <Card>
      <CardHeader title={t.order.refund} description={fill(t.order.refundLeft, { amount: ui.money(data.refundable) })} />
      <CardBody>
        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!valid) return;
            if (await onRefund({ amount: amount!, ...(reason.trim() ? { reason: reason.trim() } : {}), ...(manual ? { manual: true } : {}) })) {
              setAmount(undefined);
              setReason("");
            }
          }}
        >
          <MoneyField label={t.order.refundAmount} currency={data.order.quote.currency} value={amount} onChange={setAmount} />
          <Field label={t.order.refundReason} optional>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {data.refund.available ? (
            <>
              <p className="text-sm text-fg-muted">{fill(t.order.refundVia, { provider: data.refund.provider ?? "" })}</p>
              <Checkbox label={t.order.refundManual} checked={manual} onCheckedChange={(v) => setManual(v === true)} />
            </>
          ) : (
            <p className="text-sm text-fg-muted">{fill(t.order.refundNoProvider, { provider: data.refund.provider ?? "—" })}</p>
          )}
          <div>
            <Button type="submit" size="sm" variant="danger" loading={busy} disabled={!valid}>
              {fill(t.order.sendRefund, { amount: valid ? ui.money(amount!) : "" }).trim()}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function CustomerCard({ order, ui, others }: { order: StoredOrder; ui: CommerceUi; others: OrderDetail["customerOrders"] }) {
  const { t } = ui;
  const b = order.buyer;
  return (
    <Card>
      <CardHeader title={t.order.customer} />
      <CardBody className="grid gap-4">
        <DescriptionList
          items={[
            { key: "name", label: t.orders.customer, value: `${b.name} ${b.surname}`.trim() },
            { key: "email", label: "E-mail", value: <a className="text-accent-ink" href={`mailto:${b.email}`}>{b.email}</a>, copyable: b.email },
            { key: "phone", label: "Tel", value: b.phone, copyable: true },
            { key: "address", label: t.order.address, value: [b.address, [b.district, b.city].filter(Boolean).join(" / "), [b.zipCode, b.country].filter(Boolean).join(" ")].filter(Boolean).join("\n") },
            ...(b.company ? [{ key: "company", label: t.order.company, value: [b.company.name, b.company.taxOffice, b.company.taxNumber].filter(Boolean).join(" · ") }] : []),
            ...(order.payment ? [{ key: "payment", label: t.order.payment, value: `${order.payment.provider} · ${ui.date(order.payment.paidAt, true)}` }] : []),
          ]}
        />
        {others.length ? (
          <div className="grid gap-1 text-sm">
            <span className="font-medium">{t.order.otherOrders}</span>
            {others.map((o) => (
              <span key={o.id} className="flex justify-between gap-2">
                <AdminLink ui={ui} to={`orders/${encodeURIComponent(o.id)}`}>{o.id}</AdminLink>
                <span className="tabular-nums text-fg-muted">{ui.money(o.total, o.currency)}</span>
              </span>
            ))}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

function InvoiceCard({ data, meta, ui, busy, onIssue, onCancel }: { data: OrderDetail; meta: Meta | undefined; ui: CommerceUi; busy: boolean; onIssue: () => void; onCancel: () => void }) {
  const { t } = ui;
  if (!meta) return null;
  if (!meta.invoices.configured)
    return (
      <Card>
        <CardHeader title={t.order.invoice} />
        <CardBody>
          <p className="text-sm text-fg-muted">
            <Badge tone="outline">{t.common.notConfigured}</Badge> {t.common.notConfiguredHint}
          </p>
        </CardBody>
      </Card>
    );
  const inv = data.invoice;
  return (
    <Card>
      <CardHeader title={t.order.invoice} />
      <CardBody className="grid gap-3">
        {inv ? (
          <p className="text-sm">
            {inv.number || inv.id} · <Badge tone={inv.status === "issued" ? "success" : inv.status === "pending" ? "info" : inv.status === "error" ? "danger" : "outline"}>{t.invoices.statuses[inv.status]}</Badge>
            {inv.message ? <span className="block text-fg-muted">{inv.message}</span> : null}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {!inv || inv.status === "cancelled" || inv.status === "error" ? (
            <Button size="sm" loading={busy} onClick={onIssue} disabled={!PAID.includes(data.order.status) && data.order.status !== "refunded"}>
              {t.order.issueInvoice}
            </Button>
          ) : (
            <Button size="sm" variant="ghost" loading={busy} onClick={onCancel}>
              {t.order.cancelInvoice}
            </Button>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

function ReturnsCard({ data, ui, busy, onCreate }: { data: OrderDetail; ui: CommerceUi; busy: boolean; onCreate: (b: { lines: { lineIndex: number; qty: number }[]; reason: string }) => Promise<boolean | undefined> }) {
  const { t } = ui;
  const [open, setOpen] = React.useState(false);
  const [qty, setQty] = React.useState<Record<number, number>>({});
  const [reason, setReason] = React.useState("");
  const canStart = !!data.returnDeadline && Date.parse(data.returnDeadline) > Date.now() && ["delivered", "return_requested", "returned", "partially_refunded"].includes(data.order.status);
  if (!data.returns.length && !canStart) return null;
  const lines = Object.entries(qty)
    .filter(([, n]) => n > 0)
    .map(([i, n]) => ({ lineIndex: Number(i), qty: n }));
  return (
    <Card>
      <CardHeader title={t.order.returns} description={data.returnDeadline ? fill(t.order.returnDeadline, { date: ui.date(data.returnDeadline) }) : undefined} />
      <CardBody className="grid gap-3">
        {data.returns.map((r) => (
          <div key={r.id} className="flex items-center justify-between gap-2 text-sm">
            <AdminLink ui={ui} to={`returns?open=${encodeURIComponent(r.id)}`}>{r.lines.map((l) => `${l.qty} × ${l.name}`).join(", ")}</AdminLink>
            <Badge>{t.returnStatus[r.status]}</Badge>
          </div>
        ))}
        {canStart && !open ? (
          <div>
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              {t.order.newReturn}
            </Button>
          </div>
        ) : null}
        {open ? (
          <form
            className="grid gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (lines.length && reason.trim() && (await onCreate({ lines, reason: reason.trim() }))) {
                setOpen(false);
                setQty({});
                setReason("");
              }
            }}
          >
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">{t.order.returnLines}</legend>
              {data.order.quote.lines.map((l, i) => (
                <Field key={i} label={l.name} layout="inline">
                  <Input type="number" min={0} max={l.qty} value={qty[i] ?? 0} onChange={(e) => setQty((q) => ({ ...q, [i]: Math.max(0, Math.min(l.qty, Number(e.target.value) || 0)) }))} />
                </Field>
              ))}
            </fieldset>
            <Field label={t.order.returnReason} required>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" size="sm" loading={busy} disabled={!lines.length || !reason.trim()}>
                {t.order.createReturn}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
                {t.common.cancel}
              </Button>
            </div>
          </form>
        ) : null}
      </CardBody>
    </Card>
  );
}

function CancelCard({ data, ui, busy, onCancel }: { data: OrderDetail; ui: CommerceUi; busy: boolean; onCancel: (b: { reason?: string; manual?: boolean }) => Promise<boolean> }) {
  const { t } = ui;
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const cancellable = ["pending_payment", "paid", "processing", "partially_refunded"].includes(data.order.status);
  if (!cancellable) return null;
  return (
    <Card>
      <CardHeader title={t.order.cancelOrder} description={t.order.cancelHint} />
      <CardBody className="grid gap-3">
        {open ? (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void onCancel({ ...(reason.trim() ? { reason: reason.trim() } : {}), ...(!data.refund.available ? { manual: true } : {}) });
            }}
          >
            <Field label={t.order.cancelReason} optional>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" size="sm" variant="danger" loading={busy}>
                {t.order.cancelConfirm}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
                {t.common.cancel}
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              {t.order.cancelOrder}
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
