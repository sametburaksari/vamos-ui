"use client";
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Button, Card, CardBody, EmptyState, Field, Input, NativeSelect, PageHeader, Skeleton, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from "@vamos-ui/react";
import type { OrderStatus, OrderSummary } from "./api";
import { AdminLink, ErrorNote, OrderStatusBadge, Screen, useCommerce, useLoad } from "./shared";

const STATUSES: OrderStatus[] = ["pending_payment", "paid", "processing", "shipped", "delivered", "return_requested", "returned", "partially_refunded", "refunded", "cancelled"];

export function OrdersScreen(props: AdminScreenProps) {
  const ui = useCommerce(props);
  const { t } = ui;
  const q0 = props.query;
  const [status, setStatus] = React.useState(q0.get("status") ?? "");
  const [text, setText] = React.useState(q0.get("q") ?? "");
  const [search, setSearch] = React.useState(q0.get("q") ?? "");
  const [from, setFrom] = React.useState(q0.get("from") ?? "");
  const [to, setTo] = React.useState(q0.get("to") ?? "");
  const [more, setMore] = React.useState<{ items: OrderSummary[]; cursor?: string }>({ items: [] });
  const filter = { status, q: search, from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined, to: to ? new Date(new Date(`${to}T00:00:00`).getTime() + 86_400_000).toISOString() : undefined };
  const { data, error, loading, reload } = useLoad(async () => {
    const page = await ui.api.orders(filter);
    setMore({ items: [], ...(page.cursor ? { cursor: page.cursor } : {}) });
    return page;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.api, status, search, from, to]);

  // Keep the filters in the address bar so a reload or a shared link shows the same list.
  React.useEffect(() => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (search) p.set("q", search);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    const s = p.toString();
    if (s !== props.query.toString()) props.navigate(`${ui.href("orders")}${s ? `?${s}` : ""}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, search, from, to]);

  const items = [...(data?.items ?? []), ...more.items];
  const cursor = more.cursor ?? (more.items.length ? undefined : data?.cursor);
  const loadMore = async () => {
    if (!cursor) return;
    const page = await ui.api.orders({ ...filter, cursor });
    setMore((m) => ({ items: [...m.items, ...page.items], ...(page.cursor ? { cursor: page.cursor } : {}) }));
  };
  const exportHref = `${ui.apiUrl("/export/orders")}${status ? `?status=${encodeURIComponent(status)}` : ""}`;
  const filtered = !!(status || search || from || to);

  return (
    <Screen>
      <PageHeader title={t.orders.title} description={t.orders.description} actions={<Button asChild variant="secondary"><a href={exportHref} download>{t.common.export}</a></Button>} />
      <form
        role="search"
        className="grid items-end gap-3 @xl:grid-cols-2 @4xl:grid-cols-[2fr_1fr_1fr_1fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(text.trim());
        }}
      >
        <Field label={t.common.search}>
          <Input type="search" value={text} placeholder={t.orders.searchPlaceholder} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Field label={t.orders.status}>
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)} items={[{ value: "", label: t.common.all }, ...STATUSES.map((s) => ({ value: s, label: t.status[s] }))]} />
        </Field>
        <Field label={t.orders.from}>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={t.orders.to}>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Button type="submit">{t.common.search}</Button>
      </form>
      <ErrorNote error={error} t={t} onRetry={reload} />
      <Card>
        <CardBody>
          {loading && !data ? (
            <Skeleton className="h-40" />
          ) : items.length ? (
            <TableContainer aria-label={t.orders.title}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.orders.number}</TableHead>
                    <TableHead>{t.orders.date}</TableHead>
                    <TableHead>{t.orders.customer}</TableHead>
                    <TableHead>{t.orders.status}</TableHead>
                    <TableHead className="text-end">{t.orders.total}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell>
                        <AdminLink ui={ui} to={`orders/${encodeURIComponent(o.id)}`}>{o.id}</AdminLink>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{ui.date(o.createdAt, true)}</TableCell>
                      <TableCell>
                        <div className="grid">
                          <span>{o.name}</span>
                          <span className="text-xs text-fg-muted">{o.email}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <OrderStatusBadge status={o.status} t={t} />
                      </TableCell>
                      <TableCell className="text-end tabular-nums">{ui.money(o.total, o.currency)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <EmptyState kind={filtered ? "no-results" : "first-use"} size="sm" title={filtered ? t.orders.empty : t.orders.emptyFirst} />
          )}
          {cursor ? (
            <div className="mt-4 flex justify-center">
              <Button variant="ghost" onClick={loadMore}>
                {t.common.more}
              </Button>
            </div>
          ) : null}
        </CardBody>
      </Card>
    </Screen>
  );
}
