"use client";
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Badge, Button, Card, CardBody, CardHeader, Checkbox, EmptyState, Field, Input, NativeSelect, PageHeader, Skeleton, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from "@vamos-ui/react";
import type { StockRow } from "./api";
import { AdminLink, ErrorNote, Screen, useAction, useCommerce, useLoad, type CommerceUi } from "./shared";

export function InventoryScreen(props: AdminScreenProps) {
  const ui = useCommerce(props);
  const { t } = ui;
  const [low, setLow] = React.useState(props.query.get("low") === "1");
  const [text, setText] = React.useState("");
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(() => ui.api.stock({ q, low }), [ui.api, q, low]);
  return (
    <Screen>
      <PageHeader
        title={t.inventory.title}
        description={t.inventory.description}
        actions={
          <Button asChild variant="ghost">
            <a href={ui.apiUrl("/export/inventory")} download>
              {t.common.export}
            </a>
          </Button>
        }
      />
      <form
        role="search"
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(text.trim());
        }}
      >
        <Field label={t.common.search} className="min-w-56 flex-1">
          <Input type="search" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Button type="submit">{t.common.search}</Button>
        <Checkbox label={t.inventory.lowOnly} checked={low} onCheckedChange={(v) => setLow(v === true)} />
      </form>
      <ErrorNote error={error} t={t} onRetry={reload} />
      <Card>
        <CardBody>
          {loading && !data ? (
            <Skeleton className="h-40" />
          ) : data?.length ? (
            <TableContainer aria-label={t.inventory.title}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.inventory.sku}</TableHead>
                    <TableHead>{t.inventory.product}</TableHead>
                    <TableHead className="text-end">{t.inventory.onHand}</TableHead>
                    <TableHead className="text-end">{t.inventory.reserved}</TableHead>
                    <TableHead className="text-end">{t.inventory.available}</TableHead>
                    <TableHead>
                      <span className="sr-only">{t.inventory.adjust}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((r) => (
                    <React.Fragment key={r.sku}>
                      <TableRow>
                        <TableCell className="font-mono text-xs">{r.sku}</TableCell>
                        <TableCell>
                          {r.productId ? <AdminLink ui={ui} to={`products/${r.productId}`}>{r.name}</AdminLink> : "—"}
                          {r.variant ? <span className="text-fg-muted"> · {r.variant}</span> : null}
                        </TableCell>
                        <TableCell className="text-end tabular-nums">{r.tracked ? r.onHand : <Badge tone="outline">{t.inventory.untracked}</Badge>}</TableCell>
                        <TableCell className="text-end tabular-nums">{r.tracked ? r.reserved : ""}</TableCell>
                        <TableCell className="text-end tabular-nums">
                          {r.tracked ? (r.available === null ? t.inventory.backorder : <span className={r.lowStockAt !== null && r.available <= r.lowStockAt ? "font-semibold text-danger" : ""}>{r.available}</span>) : ""}
                        </TableCell>
                        <TableCell className="text-end">
                          <Button size="xs" variant="ghost" aria-expanded={open === r.sku} onClick={() => setOpen(open === r.sku ? null : r.sku)}>
                            {r.tracked ? t.inventory.adjust : t.inventory.startTracking}
                          </Button>
                        </TableCell>
                      </TableRow>
                      {open === r.sku ? (
                        <TableRow>
                          <TableCell colSpan={6}>
                            <StockPanel row={r} ui={ui} onDone={reload} />
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </React.Fragment>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <EmptyState size="sm" kind={q || low ? "no-results" : "first-use"} title={t.inventory.empty} />
          )}
        </CardBody>
      </Card>
    </Screen>
  );
}

function StockPanel({ row, ui, onDone }: { row: StockRow; ui: CommerceUi; onDone: () => Promise<void> }) {
  const { t } = ui;
  const [delta, setDelta] = React.useState("");
  const [reason, setReason] = React.useState("restock");
  const [onHand, setOnHand] = React.useState(String(row.onHand));
  const [lowAt, setLowAt] = React.useState(row.lowStockAt === null ? "" : String(row.lowStockAt));
  const history = useLoad(() => (row.tracked ? ui.api.stockOf(row.sku) : Promise.resolve(null)), [ui.api, row.sku, row.tracked, row.onHand]);
  const act = useAction();
  const n = Number(delta);
  return (
    <div className="grid gap-4 py-2 @3xl:grid-cols-2">
      <div className="grid content-start gap-4">
        {row.tracked ? (
          <form
            className="grid items-end gap-3 @lg:grid-cols-[1fr_1fr_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              if (Number.isInteger(n) && n !== 0) void act.run("adjust", async () => (await ui.api.adjustStock(row.sku, { delta: n, reason }), setDelta(""), await onDone()));
            }}
          >
            <Field label={t.inventory.delta}>
              <Input type="number" step={1} value={delta} onChange={(e) => setDelta(e.target.value)} />
            </Field>
            <Field label={t.inventory.reason}>
              <NativeSelect value={reason} onChange={(e) => setReason(e.target.value)} items={(Object.keys(t.inventory.reasons) as (keyof typeof t.inventory.reasons)[]).map((k) => ({ value: k, label: t.inventory.reasons[k] }))} />
            </Field>
            <Button type="submit" size="sm" loading={act.busy === "adjust"} disabled={!Number.isInteger(n) || n === 0}>
              {t.inventory.adjust}
            </Button>
          </form>
        ) : null}
        <form
          className="grid items-end gap-3 @lg:grid-cols-[1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run("set", async () => (await ui.api.setStock(row.sku, { onHand: Math.max(0, Math.floor(Number(onHand) || 0)), lowStockAt: lowAt.trim() === "" ? null : Math.max(0, Math.floor(Number(lowAt))) }), await onDone()));
          }}
        >
          <Field label={t.inventory.onHand}>
            <Input type="number" min={0} value={onHand} onChange={(e) => setOnHand(e.target.value)} />
          </Field>
          <Field label={t.inventory.lowAt} optional>
            <Input type="number" min={0} value={lowAt} onChange={(e) => setLowAt(e.target.value)} />
          </Field>
          <Button type="submit" size="sm" variant="secondary" loading={act.busy === "set"}>
            {t.common.save}
          </Button>
        </form>
        <ErrorNote error={act.error} t={t} />
      </div>
      {row.tracked ? (
        <Card variant="outline" className="min-w-0">
          <CardHeader title={t.inventory.history} />
          <CardBody>
            {history.data?.movements.length ? (
              <ul className="grid gap-1.5 text-sm">
                {history.data.movements.map((m, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {(t.inventory.reasons as Record<string, string>)[m.reason] ?? m.reason}
                      {m.ref ? <span className="text-fg-muted"> · {m.ref}</span> : null}
                      <span className="block text-xs text-fg-muted">
                        {ui.date(m.at, true)}
                        {m.by ? ` · ${m.by}` : ""}
                      </span>
                    </span>
                    <span className={`tabular-nums ${m.delta < 0 ? "text-danger" : "text-success"}`}>{m.delta > 0 ? `+${m.delta}` : m.delta}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-fg-muted">{history.loading ? t.common.loading : "—"}</p>
            )}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
