"use client";
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Badge, Button, Card, CardBody, CardHeader, Field, Input, NativeSelect, PageHeader, Skeleton, Switch } from "@vamos-ui/react";
import type { StoreSettings } from "./api";
import { ErrorNote, SavedNote, Screen, useAction, useCommerce, useLoad } from "./shared";

const CURRENCIES = ["TRY", "EUR", "USD", "GBP"];

export function SettingsScreen(props: AdminScreenProps) {
  const ui = useCommerce(props);
  const { t } = ui;
  const loaded = useLoad(() => ui.api.settings(), [ui.api]);
  const meta = useLoad(() => ui.api.meta(), [ui.api]);
  const [s, setS] = React.useState<StoreSettings | null>(null);
  const [version, setVersion] = React.useState(0);
  const [saved, setSaved] = React.useState(false);
  const act = useAction();
  React.useEffect(() => {
    if (loaded.data) {
      setS(loaded.data.settings);
      setVersion(loaded.data.version);
    }
  }, [loaded.data]);
  if (!s) return loaded.error ? <ErrorNote error={loaded.error} t={t} onRetry={loaded.reload} /> : <Skeleton className="h-64" />;
  const set = (patch: Partial<StoreSettings>) => {
    setSaved(false);
    setS((x) => (x ? { ...x, ...patch } : x));
  };
  const m = meta.data;
  return (
    <Screen>
      <PageHeader title={t.settings.title} description={t.settings.description} />
      <form
        className="grid gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run("save", async () => {
            const r = await ui.api.saveSettings(s, version);
            setS(r.settings);
            setVersion(r.version);
            setSaved(true);
          });
        }}
      >
        <ErrorNote error={act.error} t={t} onRetry={act.error ? () => void loaded.reload() : undefined} />
        <Card>
          <CardHeader title={t.settings.general} />
          <CardBody className="grid gap-4 @2xl:grid-cols-2">
            <Field label={t.settings.currency}>
              <NativeSelect value={s.currency} onChange={(e) => set({ currency: e.target.value })} items={[...new Set([s.currency, ...CURRENCIES])].map((c) => ({ value: c, label: c }))} />
            </Field>
            <Field label={t.settings.vatRate}>
              <IntInput min={0} max={100} value={s.vatRate} onChange={(n) => set({ vatRate: n })} />
            </Field>
            <Field label={t.settings.orderPrefix}>
              <Input value={s.orderPrefix} maxLength={6} onChange={(e) => set({ orderPrefix: e.target.value.replace(/[^A-Za-z0-9]/g, "") })} />
            </Field>
            <Field label={t.settings.pendingMinutes}>
              <IntInput min={5} value={s.pendingPaymentMinutes} onChange={(n) => set({ pendingPaymentMinutes: n })} />
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t.settings.returns} />
          <CardBody className="grid gap-4 @2xl:grid-cols-2">
            <Field label={t.settings.windowDays}>
              <IntInput min={0} max={365} value={s.returns.windowDays} onChange={(n) => set({ returns: { ...s.returns, windowDays: n } })} />
            </Field>
            <Field label={t.settings.shippingRefund}>
              <NativeSelect value={s.returns.shippingRefund} onChange={(e) => set({ returns: { ...s.returns, shippingRefund: e.target.value as StoreSettings["returns"]["shippingRefund"] } })} items={(["full", "always", "never"] as const).map((k) => ({ value: k, label: t.settings.shippingRefunds[k] }))} />
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t.settings.notifications} description={m && !m.mail ? t.settings.notificationsOff : undefined} />
          <CardBody className="grid gap-3 @2xl:grid-cols-2">
            {(Object.keys(t.settings.kinds) as (keyof typeof t.settings.kinds)[]).map((k) => (
              <Switch key={k} label={t.settings.kinds[k]} checked={s.notifications[k] !== false} onCheckedChange={(v) => set({ notifications: { ...s.notifications, [k]: v } })} />
            ))}
            <Field label={t.settings.replyTo} optional className="@2xl:col-span-2">
              <Input type="email" value={s.replyTo ?? ""} onChange={(e) => set({ replyTo: e.target.value || undefined })} />
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t.settings.invoices} />
          <CardBody>
            <Switch label={t.settings.autoIssue} disabled={m ? !m.invoices.configured : false} checked={s.invoices.autoIssue} onCheckedChange={(v) => set({ invoices: { autoIssue: v } })} />
          </CardBody>
        </Card>
        {m ? (
          <Card>
            <CardHeader title={t.settings.providers} description={t.common.notConfiguredHint} />
            <CardBody className="grid gap-2 text-sm">
              <Row label={t.settings.refunds} on={m.refunds.length > 0} text={m.refunds.map((r) => r.provider).join(", ")} off={t.common.notConfigured} />
              <Row label={t.nav.invoices} on={m.invoices.configured} text={m.invoices.id ?? ""} off={t.common.notConfigured} />
              <Row label={t.nav.marketplaces} on={m.marketplaces.length > 0} text={m.marketplaces.map((x) => x.name).join(", ")} off={t.common.notConfigured} />
              <Row label={t.settings.cron} on={m.cron} text={t.settings.cronOn} off={t.common.notConfigured} />
            </CardBody>
          </Card>
        ) : null}
        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" loading={act.busy === "save"}>
            {t.common.save}
          </Button>
          <SavedNote show={saved} t={t} />
        </div>
      </form>
    </Screen>
  );
}

/** Whole-number input that lets the field be empty while typing; the setting keeps its last valid value. */
function IntInput({ value, onChange, min, max }: { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  const [text, setText] = React.useState(String(value));
  React.useEffect(() => {
    setText((t) => (Number(t) === value && t.trim() !== "" ? t : String(value)));
  }, [value]);
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== "" && Number.isInteger(n)) onChange(n);
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

function Row({ label, on, text, off }: { label: string; on: boolean; text: string; off: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span>{label}</span>
      {on ? <Badge tone="success" dot>{text}</Badge> : <Badge tone="outline">{off}</Badge>}
    </div>
  );
}
