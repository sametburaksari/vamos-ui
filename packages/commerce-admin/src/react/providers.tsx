"use client";
// Marketplace and invoice status panels. They render "not configured" when the site passed no
// adapter / provider to `commerceAdmin()`.
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Badge, Button, Card, CardBody, CardHeader, DescriptionList, EmptyState, PageHeader, Skeleton, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from "@vamos-ui/react";
import { AdminLink, ErrorNote, Screen, useAction, useCommerce, useLoad } from "./shared";

export function MarketplacesScreen(props: AdminScreenProps) {
  const ui = useCommerce(props);
  const { t } = ui;
  const { data, error, loading, reload, setData } = useLoad(() => ui.api.marketplaces(), [ui.api]);
  const act = useAction();
  return (
    <Screen>
      <PageHeader title={t.marketplaces.title} description={t.marketplaces.description} />
      <ErrorNote error={error ?? act.error} t={t} onRetry={error ? reload : undefined} />
      {loading && !data ? (
        <Skeleton className="h-32" />
      ) : data?.length ? (
        <div className="grid gap-4 @3xl:grid-cols-2">
          {data.map((m) => (
            <Card key={m.id}>
              <CardHeader
                title={m.name}
                action={
                  <Button size="sm" loading={act.busy === m.id} onClick={() => act.run(m.id, async () => {
                    const state = await ui.api.syncMarketplace(m.id);
                    setData((list) => list?.map((x) => (x.id === m.id ? { ...x, state } : x)));
                  })}>
                    {t.marketplaces.sync}
                  </Button>
                }
              />
              <CardBody className="grid gap-3">
                {m.state.lastError ? <Badge tone="danger">{m.state.lastError}</Badge> : null}
                <DescriptionList
                  items={[
                    { key: "run", label: t.marketplaces.lastRun, value: m.state.lastRunAt ? ui.date(m.state.lastRunAt, true) : t.marketplaces.never },
                    { key: "pulled", label: t.marketplaces.pulled, value: m.state.pulled ?? 0 },
                    { key: "created", label: t.marketplaces.created, value: m.state.created ?? 0 },
                    { key: "pushed", label: t.marketplaces.pushed, value: m.state.pushed ?? 0 },
                    ...(m.state.rejected?.length ? [{ key: "rejected", label: t.marketplaces.rejected, value: m.state.rejected.map((r) => `${r.sku}: ${r.error}`).join("\n") }] : []),
                  ]}
                />
              </CardBody>
            </Card>
          ))}
        </div>
      ) : (
        <EmptyState title={t.marketplaces.empty} description={t.common.notConfiguredHint} />
      )}
    </Screen>
  );
}

export function InvoicesScreen(props: AdminScreenProps) {
  const ui = useCommerce(props);
  const { t } = ui;
  const { data, error, loading, reload } = useLoad(() => ui.api.invoices(), [ui.api]);
  return (
    <Screen>
      <PageHeader title={t.invoices.title} description={t.invoices.description} meta={data ? data.configured ? <Badge tone="success" dot>{data.provider}</Badge> : <Badge tone="outline">{t.common.notConfigured}</Badge> : null} />
      <ErrorNote error={error} t={t} onRetry={reload} />
      {loading && !data ? (
        <Skeleton className="h-32" />
      ) : !data?.configured ? (
        <EmptyState title={t.common.notConfigured} description={t.common.notConfiguredHint} />
      ) : data.items.length ? (
        <Card>
          <CardBody>
            <TableContainer aria-label={t.invoices.title}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.invoices.number}</TableHead>
                    <TableHead>{t.invoices.order}</TableHead>
                    <TableHead>{t.invoices.status}</TableHead>
                    <TableHead>{t.invoices.issuedAt}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((r) => (
                    <TableRow key={r.orderId}>
                      <TableCell className="font-mono text-xs">{r.invoice.number || r.invoice.id}</TableCell>
                      <TableCell>
                        <AdminLink ui={ui} to={`orders/${encodeURIComponent(r.orderId)}`}>{r.orderId}</AdminLink>
                      </TableCell>
                      <TableCell>
                        <Badge tone={r.invoice.status === "issued" ? "success" : r.invoice.status === "pending" ? "info" : r.invoice.status === "error" ? "danger" : "outline"}>{t.invoices.statuses[r.invoice.status]}</Badge>
                      </TableCell>
                      <TableCell>{r.invoice.issuedAt ? ui.date(r.invoice.issuedAt, true) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </CardBody>
        </Card>
      ) : (
        <EmptyState size="sm" title={t.invoices.empty} />
      )}
    </Screen>
  );
}
