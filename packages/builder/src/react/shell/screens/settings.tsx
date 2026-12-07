"use client";
// Site settings: general, languages, theme (seven axes + live preview), brand images, SEO
// defaults, analytics ids, cookie consent scripts, maintenance. One save bar; saves send a
// deep-merge patch with the version read, so a concurrent change surfaces as a conflict.

import * as React from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  Field,
  IconButton,
  Input,
  NativeSelect,
  RadioGroup,
  SettingsLayout,
  SettingsNav,
  SettingsRow,
  SettingsSaveBar,
  SettingsSection,
  Switch,
  TagInput,
  Textarea,
  ThemeScope,
  toast,
} from "@vamos-ui/react";
import { fontPairings } from "@vamos-ui/react/fonts";
import { ImageField, type ImageFieldValue } from "@vamos-ui/react/media";
import type { ImageRef } from "@vamos-ui/react/blocks/schema";
import { AdminApiError } from "../../../api/client";
import { ACCENT_RE, CONSENT_CATEGORIES, LocaleSchema, type ConsentCategory, type SiteSettings, type SiteTheme } from "../../../model/schemas";
import { fieldIssues, useAdmin } from "../context";
import { FormSkeleton, Screen, ScreenError, ScreenHeader, useAsync } from "../feedback";
import type { SiteWithVersion } from "../hooks";
import { IconClose, IconPlus } from "../icons";
import { pickText } from "../router";

const BUILTIN_ACCENTS = ["lime", "ocean", "ember", "rose", "graphite"] as const;
const isBuiltin = (a: string) => (BUILTIN_ACCENTS as readonly string[]).includes(a);
type Localized = string | Partial<Record<string, string>> | undefined;
type Script = SiteSettings["consent"]["scripts"][number];

interface Draft {
  name: string;
  tagline: string;
  url: string;
  locales: string[];
  defaultLocale: string;
  theme: SiteTheme;
  customAccent: string;
  logo: ImageRef | null;
  logoDark: ImageRef | null;
  favicon: string;
  titleTemplate: string;
  seoDescription: string;
  seoImage: ImageRef | null;
  noindex: boolean;
  ga4: string;
  gtm: string;
  metaPixel: string;
  plausibleDomain: string;
  consentEnabled: boolean;
  scripts: Script[];
  maintenance: boolean;
  maintenanceMessage: string;
}

function toDraft(s: SiteSettings): Draft {
  const loc = s.defaultLocale;
  const builtin = (BUILTIN_ACCENTS as readonly string[]).includes(s.theme.accent);
  return {
    name: s.name,
    tagline: pickLocale(s.tagline, loc),
    url: s.url ?? "",
    locales: [...s.locales],
    defaultLocale: s.defaultLocale,
    theme: { ...s.theme },
    customAccent: builtin ? "" : s.theme.accent,
    logo: s.brand.logo ?? null,
    logoDark: s.brand.logoDark ?? null,
    favicon: s.brand.favicon ?? "",
    titleTemplate: s.seo.titleTemplate ?? "",
    seoDescription: pickLocale(s.seo.description, loc),
    seoImage: s.seo.image ?? null,
    noindex: s.seo.noindex,
    ga4: s.analytics.ga4 ?? "",
    gtm: s.analytics.gtm ?? "",
    metaPixel: s.analytics.metaPixel ?? "",
    plausibleDomain: s.analytics.plausibleDomain ?? "",
    consentEnabled: s.consent.enabled,
    scripts: s.consent.scripts.map((x) => ({ ...x })),
    maintenance: s.maintenance.enabled,
    maintenanceMessage: pickLocale(s.maintenance.message, loc),
  };
}

const pickLocale = (v: Localized, loc: string) => (v === undefined ? "" : typeof v === "string" ? v : (v[loc] ?? ""));

/** Writes `text` for `loc` into a string-or-record value; `null` removes it (deep-merge patch). */
function localizedPatch(orig: Localized, loc: string, text: string): unknown {
  const t = text.trim();
  if (orig && typeof orig === "object") return { [loc]: t ? t : null };
  return t ? t : null;
}

/** Replace a whole object in a deep-merge patch: keys that disappear are sent as `null`. */
function replaceObject(orig: object | undefined | null, next: object | null): unknown {
  if (!next) return null;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(orig ?? {})) out[k] = null;
  return { ...out, ...next };
}

const opt = (v: string) => (v.trim() ? v.trim() : null);

function buildPatch(orig: SiteSettings, d: Draft): Record<string, unknown> {
  const loc = orig.defaultLocale;
  const theme = { ...d.theme, accent: isBuiltin(d.theme.accent) ? d.theme.accent : d.customAccent.trim() };
  const all: Record<string, unknown> = {
    name: d.name.trim(),
    tagline: localizedPatch(orig.tagline, loc, d.tagline),
    url: opt(d.url),
    locales: d.locales,
    defaultLocale: d.defaultLocale,
    theme,
    brand: { logo: replaceObject(orig.brand.logo, d.logo), logoDark: replaceObject(orig.brand.logoDark, d.logoDark), favicon: opt(d.favicon) },
    seo: { titleTemplate: opt(d.titleTemplate), description: localizedPatch(orig.seo.description, loc, d.seoDescription), image: replaceObject(orig.seo.image, d.seoImage), noindex: d.noindex },
    analytics: { ga4: opt(d.ga4), gtm: opt(d.gtm), metaPixel: opt(d.metaPixel), plausibleDomain: opt(d.plausibleDomain) },
    consent: { enabled: d.consentEnabled, scripts: d.scripts },
    maintenance: { enabled: d.maintenance, message: localizedPatch(orig.maintenance.message, loc, d.maintenanceMessage) },
  };
  // Only send sections that changed.
  const base = toDraft(orig);
  const changed = (keys: (keyof Draft)[]) => keys.some((k) => JSON.stringify(base[k]) !== JSON.stringify(d[k]));
  const sections: [string, (keyof Draft)[]][] = [
    ["name", ["name"]],
    ["tagline", ["tagline"]],
    ["url", ["url"]],
    ["locales", ["locales"]],
    ["defaultLocale", ["defaultLocale"]],
    ["theme", ["theme", "customAccent"]],
    ["brand", ["logo", "logoDark", "favicon"]],
    ["seo", ["titleTemplate", "seoDescription", "seoImage", "noindex"]],
    ["analytics", ["ga4", "gtm", "metaPixel", "plausibleDomain"]],
    ["consent", ["consentEnabled", "scripts"]],
    ["maintenance", ["maintenance", "maintenanceMessage"]],
  ];
  const patch: Record<string, unknown> = {};
  for (const [key, fields] of sections) if (changed(fields)) patch[key] = all[key];
  return patch;
}

/** ImageRef (stored) ⇄ ImageFieldValue (kit field). */
function toFieldValue(ref: ImageRef | null, locale: string): ImageFieldValue | null {
  if (!ref) return null;
  return {
    asset: { id: ref.assetId ?? ref.src, kind: "image", mime: "image/*", filename: ref.src.split("/").pop() ?? "image", size: 0, url: ref.src, width: ref.width, height: ref.height, alt: pickText(ref.alt, locale), createdAt: "" },
    ...(ref.alt ? { alt: pickText(ref.alt, locale) } : {}),
  };
}
function fromFieldValue(v: ImageFieldValue | null): ImageRef | null {
  if (!v) return null;
  const alt = (v.alt ?? v.asset.alt ?? "").trim();
  return { src: v.asset.url, width: v.asset.width ?? 1, height: v.asset.height ?? 1, ...(alt ? { alt } : { decorative: true }), ...(v.asset.id !== v.asset.url ? { assetId: v.asset.id } : {}) };
}

export function SettingsScreen() {
  const { client, m, can } = useAdmin();
  const loaded = useAsync(() => client.site.get(), [client]);
  return (
    <Screen wide>
      <ScreenHeader title={m.settings.title} description={m.settings.description} />
      {loaded.error && !loaded.data ? (
        <ScreenError error={loaded.error} onRetry={() => void loaded.reload()} />
      ) : !loaded.data ? (
        <FormSkeleton fields={6} />
      ) : (
        <SettingsForm key={loaded.data.version} site={loaded.data} readOnly={!can("site.write")} onSaved={(s) => loaded.setData(s)} onReload={() => void loaded.reload()} />
      )}
    </Screen>
  );
}

function SettingsForm({ site, readOnly, onSaved, onReload }: { site: SiteWithVersion; readOnly: boolean; onSaved: (s: SiteWithVersion) => void; onReload: () => void }) {
  const { client, m, f, locale, media, errorText } = useAdmin();
  const s = m.settings;
  const initial = React.useMemo(() => toDraft(site), [site]);
  const [d, setD] = React.useState<Draft>(initial);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState(false);
  const [issues, setIssues] = React.useState<Record<string, string>>({});
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setTheme = <K extends keyof SiteTheme>(k: K, v: SiteTheme[K]) => setD((x) => ({ ...x, theme: { ...x.theme, [k]: v } }));
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);

  const localErrors: Record<string, string> = {};
  if (!d.name.trim()) localErrors.name = s.invalid;
  if (!isBuiltin(d.theme.accent) && !ACCENT_RE.test(d.customAccent.trim())) localErrors.accent = s.accentCustomText;
  if (!d.locales.includes(d.defaultLocale)) localErrors.defaultLocale = s.invalid;
  const err = (k: string) => issues[k] ?? localErrors[k];

  const save = async () => {
    if (Object.keys(localErrors).length) {
      setError(s.invalid);
      return;
    }
    setSaving(true);
    setError(null);
    setIssues({});
    try {
      const patch = buildPatch(site, d);
      const saved = await client.site.update(patch, site.version);
      toast.success(m.common.saved);
      onSaved(saved);
    } catch (e) {
      if (e instanceof AdminApiError && e.code === "conflict") setConflict(true);
      else {
        setError(errorText(e));
        const fi = fieldIssues(e);
        setIssues(Object.fromEntries(Object.entries(fi).map(([k, v]) => [k.split(".").pop() === "accent" ? "accent" : k.split(".")[0]!, v])));
      }
    } finally {
      setSaving(false);
    }
  };

  const nav = [
    { id: "general", label: s.general },
    { id: "languages", label: s.locales },
    { id: "theme", label: s.theme },
    { id: "brand", label: s.brand },
    { id: "seo", label: s.seo },
    { id: "analytics", label: s.analytics },
    { id: "consent", label: s.consent },
    { id: "maintenance", label: s.maintenance },
  ];

  const accentValue = (BUILTIN_ACCENTS as readonly string[]).includes(d.theme.accent) ? d.theme.accent : "custom";
  const imageRow = (label: string, key: "logo" | "logoDark" | "seoImage", description?: string) => (
    <SettingsRow label={label} description={description} layout="stacked">
      {media ? (
        <ImageField adapter={media} value={toFieldValue(d[key], locale)} onChange={(v) => set(key, fromFieldValue(v))} size="sm" accept="image/*" disabled={readOnly} />
      ) : (
        <Input value={d[key]?.src ?? ""} placeholder="https://" disabled={readOnly} onChange={(e) => set(key, e.target.value ? { src: e.target.value, width: d[key]?.width ?? 1, height: d[key]?.height ?? 1, decorative: true } : null)} />
      )}
    </SettingsRow>
  );

  return (
    <>
      {conflict ? (
        <Alert
          tone="warning"
          live="assertive"
          className="mb-(--gap)"
          title={s.conflictTitle}
          actions={
            <Button size="sm" onClick={onReload}>
              {m.common.reload}
            </Button>
          }
        >
          {s.conflictText}
        </Alert>
      ) : null}
      <SettingsLayout
        nav={<SettingsNav items={nav} aria-label={m.settings.title} />}
        readOnly={readOnly}
        notice={readOnly ? <Alert tone="info">{s.readOnly}</Alert> : undefined}
      >
        <SettingsSection id="general" title={s.general}>
          <SettingsRow label={s.siteName} description={s.siteNameText} error={err("name")}>
            <Input value={d.name} onChange={(e) => set("name", e.target.value)} maxLength={120} required />
          </SettingsRow>
          <SettingsRow label={s.tagline} description={f(s.taglineText, { locale: site.defaultLocale })}>
            <Input value={d.tagline} onChange={(e) => set("tagline", e.target.value)} maxLength={200} />
          </SettingsRow>
          <SettingsRow label={s.url} description={s.urlText} error={err("url")}>
            <Input type="url" value={d.url} onChange={(e) => set("url", e.target.value)} placeholder="https://" />
          </SettingsRow>
        </SettingsSection>

        <SettingsSection id="languages" title={s.locales} description={s.localesText}>
          <SettingsRow label={s.siteLocales} description={s.siteLocalesText} error={err("locales")}>
            <TagInput
              value={d.locales}
              onValueChange={(v: string[]) => {
                const next = [...new Set(v.map((x) => x.trim()).filter((x) => LocaleSchema.safeParse(x).success))];
                set("locales", next.length ? next : d.locales);
              }}
              aria-label={s.siteLocales}
            />
          </SettingsRow>
          <SettingsRow label={s.defaultLocale} description={s.defaultLocaleText} error={err("defaultLocale")}>
            <NativeSelect value={d.defaultLocale} onChange={(e) => set("defaultLocale", e.target.value)} items={d.locales.map((l) => ({ value: l, label: l }))} />
          </SettingsRow>
        </SettingsSection>

        <SettingsSection id="theme" title={s.theme} description={s.themeText}>
          <div className="grid gap-(--gap) @min-[56rem]/shell:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
            <div className="grid content-start">
              <SettingsRow label={s.mode}>
                <RadioGroup variant="segmented" orientation="horizontal" size="sm" value={d.theme.mode} onValueChange={(v) => setTheme("mode", v as SiteTheme["mode"])} items={(["light", "dark", "system"] as const).map((v) => ({ value: v, label: s.modes[v] }))} aria-label={s.mode} />
              </SettingsRow>
              <SettingsRow label={s.material}>
                <RadioGroup variant="segmented" orientation="horizontal" size="sm" value={d.theme.material} onValueChange={(v) => setTheme("material", v as SiteTheme["material"])} items={(["solid", "glass"] as const).map((v) => ({ value: v, label: s.materials[v] }))} aria-label={s.material} />
              </SettingsRow>
              <SettingsRow label={s.accent} error={err("accent")} layout="stacked">
                <RadioGroup
                  orientation="horizontal"
                  size="sm"
                  value={accentValue}
                  aria-label={s.accent}
                  onValueChange={(v) => setTheme("accent", v)}
                  items={[
                    ...BUILTIN_ACCENTS.map((a) => ({ value: a, label: a[0]!.toUpperCase() + a.slice(1), icon: <span data-accent={a} aria-hidden className="inline-block size-3.5 rounded-full bg-accent ring-1 ring-line" /> })),
                    { value: "custom", label: s.accentCustom },
                  ]}
                />
                {accentValue === "custom" ? (
                  <Input className="mt-2 font-mono" value={d.customAccent} onChange={(e) => set("customAccent", e.target.value)} placeholder="oklch(0.62 0.18 250)" aria-label={s.accentCustom} />
                ) : null}
              </SettingsRow>
              <SettingsRow label={s.density}>
                <RadioGroup variant="segmented" orientation="horizontal" size="sm" value={d.theme.density} onValueChange={(v) => setTheme("density", v as SiteTheme["density"])} items={(["compact", "comfortable", "spacious"] as const).map((v) => ({ value: v, label: s.densities[v] }))} aria-label={s.density} />
              </SettingsRow>
              <SettingsRow label={s.font}>
                <NativeSelect value={d.theme.font} onChange={(e) => setTheme("font", e.target.value)} items={withCurrent(fontPairings.map((p) => ({ value: p.id, label: p.label })), d.theme.font)} />
              </SettingsRow>
              <SettingsRow label={s.radius}>
                <NativeSelect value={d.theme.radius} onChange={(e) => setTheme("radius", e.target.value as SiteTheme["radius"])} items={(["none", "sharp", "default", "round", "pill"] as const).map((v) => ({ value: v, label: s.radii[v] }))} />
              </SettingsRow>
              <SettingsRow label={s.scene}>
                <NativeSelect value={d.theme.scene} onChange={(e) => setTheme("scene", e.target.value as SiteTheme["scene"])} items={(["none", "paper", "warm", "ink"] as const).map((v) => ({ value: v, label: s.scenes[v] }))} />
              </SettingsRow>
            </div>
            <ThemePreview theme={d.theme} customAccent={d.customAccent} />
          </div>
        </SettingsSection>

        <SettingsSection id="brand" title={s.brand} description={media ? s.brandText : s.mediaOff}>
          {imageRow(s.logo, "logo")}
          {imageRow(s.logoDark, "logoDark")}
          <SettingsRow label={s.favicon} description={s.faviconText} error={err("favicon")}>
            <Input value={d.favicon} onChange={(e) => set("favicon", e.target.value)} placeholder="/favicon.png" />
          </SettingsRow>
        </SettingsSection>

        <SettingsSection id="seo" title={s.seo} description={s.seoText}>
          <SettingsRow label={s.titleTemplate} description={s.titleTemplateText} error={err("titleTemplate")}>
            <Input value={d.titleTemplate} onChange={(e) => set("titleTemplate", e.target.value)} placeholder="%s" maxLength={120} />
          </SettingsRow>
          <SettingsRow label={s.seoDescription} description={f(s.seoDescriptionText, { locale: site.defaultLocale })} layout="stacked">
            <Textarea value={d.seoDescription} onChange={(e) => set("seoDescription", e.target.value)} rows={3} maxLength={320} showCount />
          </SettingsRow>
          {imageRow(s.seoImage, "seoImage")}
          <SettingsRow label={s.noindex} description={s.noindexText} layout="inline">
            <Switch checked={d.noindex} onCheckedChange={(v) => set("noindex", v)} aria-label={s.noindex} />
          </SettingsRow>
        </SettingsSection>

        <SettingsSection id="analytics" title={s.analytics} description={s.analyticsText}>
          <SettingsRow label="Google Analytics 4" error={err("ga4")}>
            <Input value={d.ga4} onChange={(e) => set("ga4", e.target.value.toUpperCase())} placeholder="G-XXXXXXXXXX" className="font-mono" />
          </SettingsRow>
          <SettingsRow label="Google Tag Manager" error={err("gtm")}>
            <Input value={d.gtm} onChange={(e) => set("gtm", e.target.value.toUpperCase())} placeholder="GTM-XXXXXXX" className="font-mono" />
          </SettingsRow>
          <SettingsRow label="Meta Pixel" error={err("metaPixel")}>
            <Input value={d.metaPixel} onChange={(e) => set("metaPixel", e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="font-mono" />
          </SettingsRow>
          <SettingsRow label="Plausible" error={err("plausibleDomain")}>
            <Input value={d.plausibleDomain} onChange={(e) => set("plausibleDomain", e.target.value.toLowerCase())} placeholder="example.com" className="font-mono" />
          </SettingsRow>
        </SettingsSection>

        <SettingsSection id="consent" title={s.consent} description={s.consentText}>
          <SettingsRow label={s.consentEnabled} layout="inline">
            <Switch checked={d.consentEnabled} onCheckedChange={(v) => set("consentEnabled", v)} aria-label={s.consentEnabled} />
          </SettingsRow>
          <SettingsRow label={s.scripts} description={s.scriptsText} layout="stacked" error={err("consent")}>
            <ScriptsEditor scripts={d.scripts} onChange={(v) => set("scripts", v)} disabled={readOnly} />
          </SettingsRow>
        </SettingsSection>

        <SettingsSection id="maintenance" title={s.maintenance} description={s.maintenanceText}>
          <SettingsRow label={s.maintenanceEnabled} layout="inline">
            <Switch checked={d.maintenance} onCheckedChange={(v) => set("maintenance", v)} aria-label={s.maintenanceEnabled} />
          </SettingsRow>
          <SettingsRow label={s.maintenanceMessage} layout="stacked">
            <Textarea value={d.maintenanceMessage} onChange={(e) => set("maintenanceMessage", e.target.value)} rows={3} maxLength={500} />
          </SettingsRow>
        </SettingsSection>

        {!readOnly ? (
          <SettingsSaveBar
            dirty={dirty}
            saving={saving}
            error={error ?? undefined}
            onSave={() => void save()}
            onReset={() => {
              setD(initial);
              setError(null);
              setIssues({});
            }}
            saveLabel={m.common.save}
          />
        ) : null}
      </SettingsLayout>
    </>
  );
}

function withCurrent(items: { value: string; label: string }[], current: string) {
  return items.some((i) => i.value === current) ? items : [{ value: current, label: current }, ...items];
}

/** The theme axes applied to a small sample, live. */
function ThemePreview({ theme, customAccent }: { theme: SiteTheme; customAccent: string }) {
  const { m } = useAdmin();
  const custom = !(BUILTIN_ACCENTS as readonly string[]).includes(theme.accent);
  const accentCss = custom && ACCENT_RE.test(customAccent.trim()) ? customAccent.trim() : undefined;
  const dark = theme.mode === "dark";
  return (
    <div className="grid content-start gap-2">
      <span className="text-[12.5px] font-medium text-fg-muted">{m.settings.preview}</span>
      <ThemeScope
        theme={dark ? "dark" : theme.mode === "light" ? "light" : undefined}
        material={theme.material}
        accent={custom ? "custom" : theme.accent}
        density={theme.density}
        font={theme.font}
        radius={theme.radius}
        scene={theme.scene === "none" ? "neutral" : theme.scene}
        data-testid="theme-preview"
        className="rounded-ui-lg bg-scene p-4 text-fg ring-1 ring-line"
        style={accentCss ? ({ "--accent-base": accentCss, "--accent-ink-light": accentCss, "--accent-ink-dark": accentCss } as React.CSSProperties) : undefined}
      >
        <Card>
          <CardBody className="grid gap-3">
            <Badge tone="accent">{m.settings.theme}</Badge>
            <h3 className="font-display text-[length:calc(22px*var(--display-scale,1))] leading-tight">{m.settings.previewHeading}</h3>
            <p className="text-[13.5px] text-fg-muted">{m.settings.previewText}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" tabIndex={-1}>
                {m.settings.previewButton}
              </Button>
              <Button size="sm" tabIndex={-1}>
                {m.settings.previewSecondary}
              </Button>
            </div>
          </CardBody>
        </Card>
      </ThemeScope>
    </div>
  );
}

function ScriptsEditor({ scripts, onChange, disabled }: { scripts: Script[]; onChange: (s: Script[]) => void; disabled?: boolean }) {
  const { m } = useAdmin();
  const s = m.settings;
  const update = (i: number, patch: Partial<Script>) => onChange(scripts.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="grid gap-3">
      {scripts.map((sc, i) => (
        <div key={i} className="grid gap-2 rounded-ui border border-line p-3 @min-[40rem]/shell:grid-cols-[10rem_minmax(0,1fr)_9rem_8rem_auto] @min-[40rem]/shell:items-end">
          <Field label={s.scriptId}>
            <Input value={sc.id} onChange={(e) => update(i, { id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 40) })} className="font-mono" disabled={disabled} />
          </Field>
          <Field label={s.scriptSrc}>
            <Input type="url" value={sc.src} onChange={(e) => update(i, { src: e.target.value })} placeholder="https://" className="font-mono" disabled={disabled} />
          </Field>
          <Field label={s.scriptCategory}>
            <NativeSelect value={sc.category} onChange={(e) => update(i, { category: e.target.value as ConsentCategory })} items={CONSENT_CATEGORIES.map((c) => ({ value: c, label: s.categories[c] }))} disabled={disabled} />
          </Field>
          <Field label={s.scriptPlacement}>
            <NativeSelect value={sc.placement} onChange={(e) => update(i, { placement: e.target.value as Script["placement"] })} items={(["head", "body"] as const).map((p) => ({ value: p, label: s.placements[p] }))} disabled={disabled} />
          </Field>
          <IconButton label={m.common.remove} variant="ghost" onClick={() => onChange(scripts.filter((_, j) => j !== i))} disabled={disabled}>
            <IconClose />
          </IconButton>
        </div>
      ))}
      <div>
        <Button size="sm" onClick={() => onChange([...scripts, { id: `script-${scripts.length + 1}`, category: "analytics", src: "", placement: "body" }])} disabled={disabled || scripts.length >= 30}>
          <IconPlus />
          {s.addScript}
        </Button>
      </div>
    </div>
  );
}
