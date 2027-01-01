"use client";
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Button, Card, CardBody, CardHeader, EmptyState, PageHeader, Skeleton, Stat, StatGroup, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from "@vamos-ui/react";
import { BarChart } from "@vamos-ui/react/charts";
import { AdminLink, ErrorNote, OrderStatusBadge, Screen, useCommerce, useLoad } from "./shared";

export function OverviewScreen(props: AdminScreenProps) {
  const base = useCommerce(props);
  const { data, error, loading, reload } = useLoad(() => base.api.overview(), [base.api]);
  const ui = useCommerce(props, data?.currency);
  const { t } = ui;
  const chart = React.useMemo(() => (data?.series ?? []).map((d) => ({ day: d.day, revenue: d.revenue / 100 })), [data]);
  return (
    <Screen>
      <PageHeader size="lg" title={t.overview.title} description={t.overview.description} />
      <ErrorNote error={error} t={t} onRetry={reload} />
      {loading && !data ? (
        <Skeleton className="h-28" />
      ) : data ? (
        <>
          <StatGroup>
            <Stat label={t.overview.ordersToday} value={data.ordersToday} format="integer" />
            <Stat label={t.overview.revenueToday} value={ui.money(data.revenueToday)} />
            <Stat label={t.overview.toFulfil} value={data.toFulfil} format="integer" />
            <Stat label={t.overview.pendingReturns} value={data.pendingReturns} format="integer" />
          </StatGroup>
          <div className="grid gap-6 @4xl:grid-cols-[2fr_1fr]">
            <Card>
              <CardHeader title={t.overview.revenue} />
              <CardBody>
                <BarChart title={t.overview.revenue} data={chart} x="day" xFormat={{ date: "day-month" }} height="md" config={{ revenue: { label: t.overview.revenueSeries, format: { currency: data.currency } } }} />
              </CardBody>
            </Card>
            <Card>
              <CardHeader title={t.overview.lowStock} action={<Button size="sm" variant="ghost" onClick={() => ui.go("inventory?low=1")}>{t.overview.viewAll}</Button>} />
              <CardBody>
                {data.lowStock.length ? (
                  <ul className="grid gap-2 text-sm">
                    {data.lowStock.map((l) => (
                      <li key={l.sku} className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate">
                          {l.productId ? <AdminLink ui={ui} to={`products/${l.productId}`}>{l.name}</AdminLink> : l.sku}
                          {l.variant ? <span className="text-fg-muted"> · {l.variant}</span> : null}
                        </span>
                        <span className="tabular-nums text-fg-muted">{l.available}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-fg-muted">{t.overview.noLowStock}</p>
                )}
              </CardBody>
            </Card>
          </div>
          <Card>
            <CardHeader title={t.overview.latest} action={<Button size="sm" variant="ghost" onClick={() => ui.go("orders")}>{t.overview.viewAll}</Button>} />
            <CardBody>
              {data.latest.length ? (
                <TableContainer aria-label={t.overview.latest}>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t.orders.number}</TableHead>
                        <TableHead>{t.orders.customer}</TableHead>
                        <TableHead>{t.orders.status}</TableHead>
                        <TableHead className="text-end">{t.orders.total}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.latest.map((o) => (
                        <TableRow key={o.id}>
                          <TableCell>
                            <AdminLink ui={ui} to={`orders/${encodeURIComponent(o.id)}`}>{o.id}</AdminLink>
                          </TableCell>
                          <TableCell>{o.name}</TableCell>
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
                <EmptyState size="sm" title={t.overview.noOrders} />
              )}
            </CardBody>
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
