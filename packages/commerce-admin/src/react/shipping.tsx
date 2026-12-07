"use client";
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Badge, Button, Card, CardBody, CardHeader, Checkbox, Field, Input, NativeSelect, PageHeader, Skeleton } from "@vamos-ui/react";
import type { ShippingConfig } from "./api";
import { ErrorNote, MoneyField, SavedNote, Screen, fill, splitList, useAction, useCommerce, useLoad, type CommerceUi } from "./shared";

type Method = ShippingConfig["methods"][number];
type Rate = Method["rate"];

const newMethod = (n: number): Method => ({ id: n ? `method-${n + 1}` : "standard", label: "", rate: { kind: "flat", amount: 0 } });

export function ShippingScreen(props: AdminScreenProps) {
  const ui0 = useCommerce(props);
  const meta = useLoad(() => ui0.api.meta(), [ui0.api]);
  const ui = useCommerce(props, meta.data?.currency);
  const { t } = ui;
  const loaded = useLoad(() => ui.api.shipping(), [ui.api]);
  const [cfg, setCfg] = React.useState<ShippingConfig | null>(null);
  const [version, setVersion] = React.useState(0);
  const [saved, setSaved] = React.useState(false);
  const act = useAction();
  React.useEffect(() => {
    if (loaded.data) {
      setCfg(loaded.data.config);
      setVersion(loaded.data.version);
    }
  }, [loaded.data]);
  if (!cfg || !loaded.data) return loaded.error ? <ErrorNote error={loaded.error} t={t} onRetry={loaded.reload} /> : <Skeleton className="h-64" />;
  const currency = meta.data?.currency ?? "TRY";
  const update = (next: ShippingConfig) => {
    setSaved(false);
    setCfg(next);
  };
  const setMethod = (i: number, patch: Partial<Method>) => update({ ...cfg, methods: cfg.methods.map((m, k) => (k === i ? { ...m, ...patch } : m)) });
  const carriers = cfg.carriers;
  const allCarriers = [...loaded.data.registry.map((c) => ({ id: c.id, name: c.name, verified: c.verified })), ...carriers.custom.map((c) => ({ id: c.id, name: c.name, verified: true }))];
  return (
    <Screen>
      <PageHeader title={t.shipping.title} description={t.shipping.description} />
      <form
        className="grid gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run("save", async () => {
            const r = await ui.api.saveShipping(cfg, version);
            setCfg(r.config);
            setVersion(r.version);
            setSaved(true);
          });
        }}
      >
        <ErrorNote error={act.error} t={t} />
        <Card>
          <CardHeader title={t.shipping.methods} action={<Button size="sm" variant="secondary" onClick={() => update({ ...cfg, methods: [...cfg.methods, newMethod(cfg.methods.length)] })}>{t.shipping.addMethod}</Button>} />
          <CardBody className="grid gap-6">
            {!cfg.methods.length ? <p className="text-sm text-fg-muted">{t.shipping.noMethods}</p> : null}
            {cfg.methods.map((m, i) => (
              <fieldset key={i} className="grid gap-4 rounded-ui border border-line p-4">
                <legend className="px-1 text-sm font-medium">{m.label || m.id}</legend>
                <div className="grid gap-4 @2xl:grid-cols-3">
                  <Field label={t.shipping.label} required>
                    <Input value={m.label} onChange={(e) => setMethod(i, { label: e.target.value })} />
                  </Field>
                  <Field label={t.shipping.id}>
                    <Input value={m.id} onChange={(e) => setMethod(i, { id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} />
                  </Field>
                  <Field label={t.shipping.rate}>
                    <NativeSelect
                      value={m.rate.kind}
                      onChange={(e) => {
                        const kind = e.target.value as Rate["kind"];
                        setMethod(i, { rate: kind === "flat" ? { kind, amount: 0 } : { kind, tiers: [{ upTo: kind === "weight" ? 1000 : 3, amount: 0 }] } });
                      }}
                      items={(["flat", "weight", "desi"] as const).map((k) => ({ value: k, label: t.shipping.rateKinds[k] }))}
                    />
                  </Field>
                </div>
                {m.rate.kind === "flat" ? (
                  <div className="max-w-xs">
                    <MoneyField label={t.shipping.amount} currency={currency} value={m.rate.amount} onChange={(v) => setMethod(i, { rate: { kind: "flat", amount: v ?? 0 } })} />
                  </div>
                ) : (
                  <TiersEditor ui={ui} currency={currency} rate={m.rate} onChange={(rate) => setMethod(i, { rate })} />
                )}
                <div className="grid gap-4 @2xl:grid-cols-3">
                  <MoneyField label={t.shipping.freeOver} currency={currency} value={m.freeOver} onChange={(v) => setMethod(i, { freeOver: v })} />
                  <MoneyField label={t.shipping.codFee} currency={currency} value={m.codFee} onChange={(v) => setMethod(i, { codFee: v })} />
                  <Field label={t.shipping.carrier} optional>
                    <NativeSelect value={m.carrier ?? ""} onChange={(e) => setMethod(i, { carrier: e.target.value || undefined })} items={[{ value: "", label: t.common.none }, ...allCarriers.map((c) => ({ value: c.id, label: c.name }))]} />
                  </Field>
                  <Field label={t.shipping.regions} hint={t.shipping.regionsHint} optional>
                    <Input value={(m.regions ?? []).join(", ")} onChange={(e) => setMethod(i, { regions: splitList(e.target.value).length ? splitList(e.target.value) : undefined })} />
                  </Field>
                  <Field label={t.shipping.excluded} optional>
                    <Input value={(m.excludedRegions ?? []).join(", ")} onChange={(e) => setMethod(i, { excludedRegions: splitList(e.target.value).length ? splitList(e.target.value) : undefined })} />
                  </Field>
                </div>
                <div>
                  <Button size="sm" variant="ghost" onClick={() => update({ ...cfg, methods: cfg.methods.filter((_, k) => k !== i), ...(cfg.defaultMethod === m.id ? { defaultMethod: undefined } : {}) })}>
                    {t.common.remove}
                  </Button>
                </div>
              </fieldset>
            ))}
            {cfg.methods.length > 1 ? (
              <div className="max-w-xs">
                <Field label={t.shipping.defaultMethod} optional>
                  <NativeSelect value={cfg.defaultMethod ?? ""} onChange={(e) => update({ ...cfg, defaultMethod: e.target.value || undefined })} items={[{ value: "", label: t.common.none }, ...cfg.methods.map((m) => ({ value: m.id, label: m.label || m.id }))]} />
                </Field>
              </div>
            ) : null}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t.shipping.carriers} description={t.shipping.enabled} />
          <CardBody className="grid gap-4">
            <div className="grid gap-2 @2xl:grid-cols-2">
              {loaded.data.registry.map((c) => (
                <div key={c.id} className="flex items-center gap-2">
                  <Checkbox
                    label={c.name}
                    checked={!carriers.enabled.length || carriers.enabled.includes(c.id)}
                    onCheckedChange={(v) => {
                      const cur = carriers.enabled.length ? carriers.enabled : loaded.data!.registry.map((x) => x.id);
                      update({ ...cfg, carriers: { ...carriers, enabled: v === true ? [...new Set([...cur, c.id])] : cur.filter((x) => x !== c.id) } });
                    }}
                  />
                  {!c.verified ? <Badge tone="warning">{t.shipping.unverified}</Badge> : null}
                </div>
              ))}
            </div>
            <div className="max-w-xs">
              <Field label={t.shipping.defaultCarrier} optional>
                <NativeSelect value={carriers.default ?? ""} onChange={(e) => update({ ...cfg, carriers: { ...carriers, default: e.target.value || undefined } })} items={[{ value: "", label: t.common.none }, ...allCarriers.map((c) => ({ value: c.id, label: c.name }))]} />
              </Field>
            </div>
            <fieldset className="grid gap-3">
              <legend className="text-sm font-medium">{t.shipping.custom}</legend>
              <p className="text-sm text-fg-muted">{fill(t.shipping.customHint, { code: "{code}" })}</p>
              {carriers.custom.map((c, i) => (
                <div key={i} className="grid items-end gap-3 @2xl:grid-cols-[1fr_1fr_2fr_auto]">
                  <Field label={t.shipping.id}>
                    <Input value={c.id} onChange={(e) => update({ ...cfg, carriers: { ...carriers, custom: carriers.custom.map((x, k) => (k === i ? { ...x, id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") } : x)) } })} />
                  </Field>
                  <Field label={t.shipping.name}>
                    <Input value={c.name} onChange={(e) => update({ ...cfg, carriers: { ...carriers, custom: carriers.custom.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) } })} />
                  </Field>
                  <Field label={t.shipping.trackingUrl}>
                    <Input type="url" value={c.trackingUrl} placeholder="https://…/{code}" onChange={(e) => update({ ...cfg, carriers: { ...carriers, custom: carriers.custom.map((x, k) => (k === i ? { ...x, trackingUrl: e.target.value } : x)) } })} />
                  </Field>
                  <Button variant="ghost" onClick={() => update({ ...cfg, carriers: { ...carriers, custom: carriers.custom.filter((_, k) => k !== i) } })}>
                    {t.common.remove}
                  </Button>
                </div>
              ))}
              <div>
                <Button size="sm" variant="secondary" onClick={() => update({ ...cfg, carriers: { ...carriers, custom: [...carriers.custom, { id: "", name: "", trackingUrl: "https://" }] } })}>
                  {t.shipping.addCarrier}
                </Button>
              </div>
            </fieldset>
          </CardBody>
        </Card>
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

function TiersEditor({ ui, currency, rate, onChange }: { ui: CommerceUi; currency: string; rate: Extract<Rate, { tiers: unknown }>; onChange: (r: Rate) => void }) {
  const { t } = ui;
  const unit = rate.kind === "weight" ? "g" : "desi";
  return (
    <fieldset className="grid gap-3">
      <legend className="text-sm font-medium">{t.shipping.tiers}</legend>
      {rate.tiers.map((tier, k) => (
        <div key={k} className="grid items-end gap-3 @xl:grid-cols-[1fr_1fr_auto]">
          <Field label={`${t.shipping.upTo} (${unit})`}>
            <Input type="number" min={0} value={tier.upTo} onChange={(e) => onChange({ ...rate, tiers: rate.tiers.map((x, j) => (j === k ? { ...x, upTo: Number(e.target.value) || 0 } : x)) })} />
          </Field>
          <MoneyField label={t.shipping.amount} currency={currency} value={tier.amount} onChange={(v) => onChange({ ...rate, tiers: rate.tiers.map((x, j) => (j === k ? { ...x, amount: v ?? 0 } : x)) })} />
          <Button variant="ghost" disabled={rate.tiers.length < 2} onClick={() => onChange({ ...rate, tiers: rate.tiers.filter((_, j) => j !== k) })}>
            {t.common.remove}
          </Button>
        </div>
      ))}
      <div>
        <Button size="sm" variant="secondary" onClick={() => onChange({ ...rate, tiers: [...rate.tiers, { upTo: (rate.tiers[rate.tiers.length - 1]?.upTo ?? 0) * 2 || 1, amount: rate.tiers[rate.tiers.length - 1]?.amount ?? 0 }] })}>
          {t.shipping.addTier}
        </Button>
      </div>
    </fieldset>
  );
}
