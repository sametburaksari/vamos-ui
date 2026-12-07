"use client";
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, NativeSelect, PageHeader, Skeleton, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from "@vamos-ui/react";
import type { StoredCoupon } from "./api";
import { ErrorNote, MoneyField, Screen, fill, useAction, useCommerce, useLoad, type CommerceUi } from "./shared";

type CouponDraft = Omit<StoredCoupon, "createdAt" | "updatedAt">;
const blank = (): CouponDraft => ({ code: "", kind: "percent", value: 10, active: true });
/** datetime-local value ↔ ISO. */
const toLocal = (iso?: string) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : undefined);

export function CouponsScreen(props: AdminScreenProps) {
  const ui0 = useCommerce(props);
  const meta = useLoad(() => ui0.api.meta(), [ui0.api]);
  const ui = useCommerce(props, meta.data?.currency);
  const { t } = ui;
  const { data, error, loading, reload } = useLoad(() => ui.api.coupons(), [ui.api]);
  const [editing, setEditing] = React.useState<{ previous: string; draft: CouponDraft } | null>(null);
  const [confirm, setConfirm] = React.useState<string | null>(null);
  const act = useAction();
  const currency = meta.data?.currency ?? "TRY";
  const describe = (c: StoredCoupon) => (c.kind === "percent" ? `%${c.value}` : c.kind === "amount" ? ui.money(c.value ?? 0, currency) : t.coupons.kinds["free-shipping"]);
  return (
    <Screen>
      <PageHeader title={t.coupons.title} description={t.coupons.description} actions={<Button variant="primary" onClick={() => setEditing({ previous: "", draft: blank() })}>{t.coupons.new}</Button>} />
      <ErrorNote error={error ?? act.error} t={t} onRetry={error ? reload : undefined} />
      {editing ? (
        <CouponForm
          ui={ui}
          currency={currency}
          value={editing.draft}
          busy={act.busy === "save"}
          onCancel={() => setEditing(null)}
          onSave={(d) =>
            act.run("save", async () => {
              await ui.api.saveCoupon(editing.previous || d.code, d);
              setEditing(null);
              await reload();
            })
          }
        />
      ) : null}
      <Card>
        <CardBody>
          {loading && !data ? (
            <Skeleton className="h-32" />
          ) : data?.length ? (
            <TableContainer aria-label={t.coupons.title}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.coupons.code}</TableHead>
                    <TableHead>{t.coupons.kind}</TableHead>
                    <TableHead>{t.coupons.endsAt}</TableHead>
                    <TableHead>{t.coupons.active}</TableHead>
                    <TableHead>
                      <span className="sr-only">{t.common.edit}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((c) => (
                    <TableRow key={c.code}>
                      <TableCell className="font-mono">{c.code}</TableCell>
                      <TableCell>{describe(c)}</TableCell>
                      <TableCell>{c.endsAt ? ui.date(c.endsAt, true) : "—"}</TableCell>
                      <TableCell>
                        <Badge tone={c.active ? "success" : "outline"}>{c.active ? t.common.yes : t.common.no}</Badge>
                      </TableCell>
                      <TableCell className="text-end">
                        <div className="flex justify-end gap-1">
                          <Button size="xs" variant="ghost" onClick={() => setEditing({ previous: c.code, draft: (({ createdAt: _a, updatedAt: _b, ...d }) => d)(c) })}>
                            {t.common.edit}
                          </Button>
                          {confirm === c.code ? (
                            <Button size="xs" variant="danger" aria-label={fill(t.coupons.deleteConfirm, { code: c.code })} onClick={() => act.run("delete", async () => (await ui.api.deleteCoupon(c.code), setConfirm(null), await reload()))}>
                              {t.common.delete}?
                            </Button>
                          ) : (
                            <Button size="xs" variant="ghost" onClick={() => setConfirm(c.code)}>
                              {t.common.delete}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <EmptyState size="sm" title={t.coupons.empty} />
          )}
        </CardBody>
      </Card>
    </Screen>
  );
}

function CouponForm({ ui, currency, value, busy, onSave, onCancel }: { ui: CommerceUi; currency: string; value: CouponDraft; busy: boolean; onSave: (d: CouponDraft) => void; onCancel: () => void }) {
  const { t } = ui;
  const [d, setD] = React.useState(value);
  const set = <K extends keyof CouponDraft>(k: K, v: CouponDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  return (
    <Card>
      <CardHeader title={value.code || t.coupons.new} />
      <CardBody>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const clean = Object.fromEntries(Object.entries({ ...d, code: d.code.trim(), ...(d.kind === "free-shipping" ? { value: undefined } : {}) }).filter(([, v]) => v !== undefined && v !== "")) as CouponDraft;
            onSave(clean);
          }}
        >
          <div className="grid gap-4 @xl:grid-cols-2">
            <Field label={t.coupons.code} required>
              <Input value={d.code} onChange={(e) => set("code", e.target.value.toUpperCase())} autoComplete="off" />
            </Field>
            <Field label={t.coupons.kind}>
              <NativeSelect value={d.kind} onChange={(e) => set("kind", e.target.value as CouponDraft["kind"])} items={(["percent", "amount", "free-shipping"] as const).map((k) => ({ value: k, label: t.coupons.kinds[k] }))} />
            </Field>
            {d.kind === "percent" ? (
              <Field label={t.coupons.percent} required>
                <Input type="number" min={1} max={100} value={d.value ?? ""} onChange={(e) => set("value", e.target.value ? Number(e.target.value) : undefined)} />
              </Field>
            ) : d.kind === "amount" ? (
              <MoneyField label={t.coupons.amount} currency={currency} value={d.value} onChange={(v) => set("value", v)} required />
            ) : null}
            <MoneyField label={t.coupons.minSubtotal} currency={currency} value={d.minSubtotal} onChange={(v) => set("minSubtotal", v)} />
            {d.kind === "percent" ? <MoneyField label={t.coupons.maxDiscount} currency={currency} value={d.maxDiscount} onChange={(v) => set("maxDiscount", v)} /> : null}
            <Field label={t.coupons.startsAt} optional>
              <Input type="datetime-local" value={toLocal(d.startsAt)} onChange={(e) => set("startsAt", fromLocal(e.target.value))} />
            </Field>
            <Field label={t.coupons.endsAt} optional>
              <Input type="datetime-local" value={toLocal(d.endsAt)} onChange={(e) => set("endsAt", fromLocal(e.target.value))} />
            </Field>
            <Field label={t.coupons.note} optional>
              <Input value={d.note ?? ""} onChange={(e) => set("note", e.target.value || undefined)} />
            </Field>
          </div>
          <Switch label={t.coupons.active} checked={d.active} onCheckedChange={(v) => set("active", v)} />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" loading={busy} disabled={d.code.trim().length < 2}>
              {t.common.save}
            </Button>
            <Button type="button" variant="ghost" onClick={onCancel}>
              {t.common.cancel}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
