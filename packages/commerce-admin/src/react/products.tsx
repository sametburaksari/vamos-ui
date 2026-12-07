"use client";
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Badge, Button, Card, CardBody, EmptyState, Field, Input, NativeSelect, PageHeader, Skeleton, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from "@vamos-ui/react";
import { AdminLink, ErrorNote, Screen, fill, useCommerce, useLoad } from "./shared";

export function ProductsScreen(props: AdminScreenProps) {
  const ui = useCommerce(props);
  const { t } = ui;
  const [text, setText] = React.useState(props.query.get("q") ?? "");
  const [q, setQ] = React.useState(props.query.get("q") ?? "");
  const [status, setStatus] = React.useState(props.query.get("status") ?? "");
  const { data, error, loading, reload } = useLoad(() => ui.api.products({ q, status }), [ui.api, q, status]);
  const meta = useLoad(() => ui.api.meta(), [ui.api]);
  const currency = meta.data?.currency ?? "TRY";
  const filtered = !!(q || status);
  return (
    <Screen>
      <PageHeader
        title={t.products.title}
        description={t.products.description}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="ghost">
              <a href={ui.apiUrl("/export/products")} download>
                {t.common.export}
              </a>
            </Button>
            <Button variant="primary" onClick={() => ui.go("products/new")}>
              {t.products.new}
            </Button>
          </div>
        }
      />
      <form
        role="search"
        className="grid items-end gap-3 @2xl:grid-cols-[2fr_1fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(text.trim());
        }}
      >
        <Field label={t.common.search}>
          <Input type="search" value={text} placeholder={t.products.searchPlaceholder} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Field label={t.products.status}>
          <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)} items={[{ value: "", label: t.common.all }, ...(["active", "draft", "archived"] as const).map((s) => ({ value: s, label: t.productStatus[s] }))]} />
        </Field>
        <Button type="submit">{t.common.search}</Button>
      </form>
      <ErrorNote error={error} t={t} onRetry={reload} />
      <Card>
        <CardBody>
          {loading && !data ? (
            <Skeleton className="h-40" />
          ) : data?.length ? (
            <TableContainer aria-label={t.products.title}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.products.name}</TableHead>
                    <TableHead>{t.products.status}</TableHead>
                    <TableHead className="text-end">{t.products.stock}</TableHead>
                    <TableHead className="text-end">{t.products.price}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          {p.image ? <img src={p.image.src} alt="" width={40} height={40} className="size-10 shrink-0 rounded-ui-sm object-cover" /> : <span aria-hidden className="size-10 shrink-0 rounded-ui-sm bg-selected" />}
                          <div className="grid min-w-0">
                            <AdminLink ui={ui} to={`products/${p.id}`}>{p.name}</AdminLink>
                            <span className="truncate text-xs text-fg-muted">{p.variants ? fill(t.products.variants, { count: p.variants }) : (p.sku ?? "")}</span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge tone={p.status === "active" ? "success" : p.status === "draft" ? "neutral" : "outline"}>{t.productStatus[p.status]}</Badge>
                      </TableCell>
                      <TableCell className="text-end tabular-nums">{p.stock === null ? <span className="text-fg-muted">{t.products.untracked}</span> : p.stock}</TableCell>
                      <TableCell className="text-end tabular-nums">{ui.money(p.price, currency)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : filtered ? (
            <EmptyState kind="no-results" size="sm" title={t.products.noMatch} />
          ) : (
            <EmptyState title={t.products.empty} description={t.products.emptyHint} actions={<Button variant="primary" onClick={() => ui.go("products/new")}>{t.products.new}</Button>} />
          )}
        </CardBody>
      </Card>
    </Screen>
  );
}
