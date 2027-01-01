"use client";
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Badge, Button, Card, CardBody, EmptyState, Field, Input, NativeSelect, PageHeader, Skeleton } from "@vamos-ui/react";
import type { ReturnRequest } from "./api";
import { AdminLink, ErrorNote, Screen, useAction, useCommerce, useLoad, type CommerceUi } from "./shared";

const STATUSES = ["requested", "approved", "received", "refunded", "rejected"] as const;

export function ReturnsScreen(props: AdminScreenProps) {
  const ui0 = useCommerce(props);
  const meta = useLoad(() => ui0.api.meta(), [ui0.api]);
  const ui = useCommerce(props, meta.data?.currency);
  const { t } = ui;
  const [status, setStatus] = React.useState(props.query.get("status") ?? "");
  const openId = props.query.get("open");
  const { data, error, loading, reload, setData } = useLoad(() => ui.api.returns(status || undefined), [ui.api, status]);
  const refundable = new Set((meta.data?.refunds ?? []).map((r) => r.provider));
  return (
    <Screen>
      <PageHeader title={t.returns.title} description={t.returns.description} />
      <div className="max-w-xs">
        <Field label={t.orders.status}>
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)} items={[{ value: "", label: t.common.all }, ...STATUSES.map((s) => ({ value: s, label: t.returnStatus[s] }))]} />
        </Field>
      </div>
      <ErrorNote error={error} t={t} onRetry={reload} />
      {loading && !data ? (
        <Skeleton className="h-40" />
      ) : data?.length ? (
        <ul className="grid gap-4">
          {data.map((r) => (
            <li key={r.id}>
              <ReturnCard ret={r} ui={ui} highlight={r.id === openId} hasRefunder={refundable.size > 0} onChange={(next) => setData((list) => list?.map((x) => (x.id === next.id ? next : x)))} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState size="sm" kind={status ? "no-results" : "first-use"} title={t.returns.empty} />
      )}
    </Screen>
  );
}

function ReturnCard({ ret, ui, highlight, hasRefunder, onChange }: { ret: ReturnRequest; ui: CommerceUi; highlight: boolean; hasRefunder: boolean; onChange: (r: ReturnRequest) => void }) {
  const { t } = ui;
  const [message, setMessage] = React.useState("");
  const act = useAction();
  const run = (key: string, fn: () => Promise<ReturnRequest>) => act.run(key, async () => onChange(await fn()));
  const tone = ret.status === "requested" ? "danger" : ret.status === "approved" || ret.status === "received" ? "warning" : ret.status === "refunded" ? "success" : "outline";
  return (
    <Card aria-current={highlight ? "true" : undefined} className={highlight ? "ring-2 ring-accent-ink" : undefined}>
      <CardBody className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid">
            <AdminLink ui={ui} to={`orders/${encodeURIComponent(ret.orderId)}`}>{ret.orderId}</AdminLink>
            <span className="text-xs text-fg-muted">{ui.date(ret.createdAt, true)}</span>
          </div>
          <Badge tone={tone} dot>
            {t.returnStatus[ret.status]}
          </Badge>
        </div>
        <p className="text-sm">{ret.lines.map((l) => `${l.qty} × ${l.name}${l.sku ? ` (${l.sku})` : ""}`).join(", ")}</p>
        <p className="text-sm text-fg-muted">
          {t.returns.reason}: {ret.reason}
          {ret.note ? ` · ${ret.note}` : ""}
        </p>
        {ret.refundAmount !== undefined ? (
          <p className="text-sm">
            {t.returns.amount}: <span className="font-medium tabular-nums">{ui.money(ret.refundAmount)}</span>
          </p>
        ) : null}
        {ret.status === "requested" || ret.status === "approved" || ret.status === "received" ? (
          <div className="grid gap-3">
            {ret.status !== "received" ? (
              <Field label={t.returns.message} optional>
                <Input value={message} onChange={(e) => setMessage(e.target.value)} />
              </Field>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {ret.status === "requested" ? (
                <Button size="sm" variant="primary" loading={act.busy === "approve"} onClick={() => run("approve", () => ui.api.returnAction(ret.id, "approve", message ? { message } : {}))}>
                  {t.returns.approve}
                </Button>
              ) : null}
              {ret.status === "approved" ? (
                <Button size="sm" variant="primary" loading={act.busy === "receive"} onClick={() => run("receive", () => ui.api.returnAction(ret.id, "receive"))}>
                  {t.returns.receive}
                </Button>
              ) : null}
              {ret.status === "approved" || ret.status === "received" ? (
                <>
                  {hasRefunder ? (
                    <Button size="sm" variant="danger" loading={act.busy === "refund"} onClick={() => run("refund", () => ui.api.refundReturn(ret.id))}>
                      {t.returns.refund}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="secondary" loading={act.busy === "manual"} onClick={() => run("manual", () => ui.api.refundReturn(ret.id, { manual: true }))}>
                    {t.returns.refundManual}
                  </Button>
                </>
              ) : null}
              {ret.status !== "received" ? (
                <Button size="sm" variant="ghost" loading={act.busy === "reject"} onClick={() => run("reject", () => ui.api.returnAction(ret.id, "reject", message ? { message } : {}))}>
                  {t.returns.reject}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
        <ErrorNote error={act.error} t={t} />
      </CardBody>
    </Card>
  );
}
