"use client";
// Helpers shared by the store screens: data loading, money/date formatting, status badges, errors,
// in-admin links and the money field.
import * as React from "react";
import { AdminApiError } from "@vamos-ui/builder";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Alert, Badge, Button, CurrencyInput, Field, type BadgeProps } from "@vamos-ui/react";
import { formatMoney, toDecimal } from "@vamos-ui/react/commerce";
import { commerceApi, type CommerceApi, type OrderStatus } from "./api";
import { fill, stringsFor, type Strings } from "./i18n";

export interface CommerceUi {
  api: CommerceApi;
  /** The shell's admin client (media library, session). */
  client: AdminScreenProps["client"];
  t: Strings;
  locale: string;
  intl: string;
  money: (minor: number, currency?: string) => string;
  date: (iso: string, withTime?: boolean) => string;
  /** Admin URL inside the store section: href("orders/ORD-1"). */
  href: (path?: string) => string;
  go: (path?: string) => void;
  /** API URL for documents opened in a new tab (packing slip, PDF). */
  apiUrl: (path: string) => string;
}

export const ApiBaseContext = React.createContext("/admin/api");

export function useCommerce(props: AdminScreenProps, currency = "TRY"): CommerceUi {
  const apiBase = React.useContext(ApiBaseContext);
  const { client, locale, basePath, navigate } = props;
  return React.useMemo(() => {
    const intl = locale.toLowerCase().startsWith("tr") ? "tr-TR" : "en-GB";
    const href = (path = "") => `${basePath.replace(/\/+$/, "")}/commerce${path ? `/${path.replace(/^\/+/, "")}` : ""}`;
    return {
      api: commerceApi(client),
      client,
      t: stringsFor(locale),
      locale,
      intl,
      money: (minor: number, cur = currency) => formatMoney(minor, cur, intl, "narrowSymbol"),
      date: (iso: string, withTime = false) => new Date(iso).toLocaleString(intl, withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }),
      href,
      go: (path = "") => navigate(href(path)),
      apiUrl: (path: string) => `${apiBase.replace(/\/+$/, "")}/commerce${path}`,
    };
  }, [client, locale, basePath, navigate, apiBase, currency]);
}

export interface Loaded<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
  setData: React.Dispatch<React.SetStateAction<T | undefined>>;
}

/** Loads on mount and when `deps` change; `reload` re-runs. Ignores answers that arrive after a newer request. */
export function useLoad<T>(fn: () => Promise<T>, deps: React.DependencyList): Loaded<T> {
  const [data, setData] = React.useState<T>();
  const [error, setError] = React.useState<unknown>(null);
  const [loading, setLoading] = React.useState(true);
  const seq = React.useRef(0);
  const fnRef = React.useRef(fn);
  fnRef.current = fn;
  const reload = React.useCallback(async () => {
    const n = ++seq.current;
    setLoading(true);
    try {
      const v = await fnRef.current();
      if (n === seq.current) {
        setData(v);
        setError(null);
      }
    } catch (e) {
      if (n === seq.current) setError(e);
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => void reload(), deps);
  return { data, error, loading, reload, setData };
}

/** Runs an action with a busy flag and an error slot. */
export function useAction() {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<unknown>(null);
  const run = React.useCallback(async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(key);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e);
      return undefined;
    } finally {
      setBusy(null);
    }
  }, []);
  return { busy, error, setError, run };
}

export function errorText(error: unknown, t: Strings): string {
  if (error instanceof AdminApiError) {
    if (error.code === "conflict" && /changed this/.test(error.message)) return t.common.conflict;
    if (error.code === "forbidden") return t.common.forbidden;
    const issue = error.issues?.[0];
    return issue && issue.message !== error.message ? `${error.message} (${issue.path}: ${issue.message})` : error.message;
  }
  return t.common.error;
}

export function ErrorNote({ error, t, onRetry }: { error: unknown; t: Strings; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <Alert tone="danger" live="assertive" actions={onRetry ? <Button size="sm" onClick={onRetry}>{t.common.retry}</Button> : undefined}>
      {errorText(error, t)}
    </Alert>
  );
}

export function SavedNote({ show, t }: { show: boolean; t: Strings }) {
  return (
    <span role="status" className="text-sm text-fg-muted">
      {show ? t.common.saved : ""}
    </span>
  );
}

const STATUS_TONE: Record<OrderStatus, NonNullable<BadgeProps["tone"]>> = {
  pending_payment: "neutral",
  paid: "info",
  processing: "accent",
  shipped: "info",
  delivered: "success",
  cancelled: "outline",
  refunded: "warning",
  partially_refunded: "warning",
  return_requested: "danger",
  returned: "warning",
};

export function OrderStatusBadge({ status, t }: { status: OrderStatus; t: Strings }) {
  return (
    <Badge tone={STATUS_TONE[status] ?? "neutral"} dot>
      {t.status[status] ?? status}
    </Badge>
  );
}

/** An in-admin link: a real `<a href>` (open in new tab works) that navigates client-side on a plain click. */
export function AdminLink({ to, ui, children, className }: { to: string; ui: CommerceUi; children: React.ReactNode; className?: string }) {
  return (
    <a
      href={ui.href(to)}
      className={className ?? "font-medium text-accent-ink underline-offset-4 hover:underline focus-ring rounded-ui-sm"}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        ui.go(to);
      }}
    >
      {children}
    </a>
  );
}

/** Minor units ↔ the kit's decimal currency input. */
export function MoneyField({ label, value, onChange, currency, hint, id, required }: { label: string; value: number | undefined; onChange: (minor: number | undefined) => void; currency: string; hint?: string; id?: string; required?: boolean }) {
  const decimal = value === undefined ? null : toDecimal(value);
  return (
    <Field label={label} hint={hint} id={id} required={required}>
      <CurrencyInput
        currency={currency}
        value={decimal}
        onValueChange={(raw) => {
          if (raw === null || raw === "") return onChange(undefined);
          const [whole, frac = ""] = raw.split(".");
          const n = Number(whole) * 100 + Number((frac + "00").slice(0, 2)) * (raw.startsWith("-") ? -1 : 1);
          onChange(Number.isFinite(n) ? Math.round(n) : undefined);
        }}
      />
    </Field>
  );
}

/** Parses a typed decimal ("149,90" or "149.90") into minor units. */
export function parseMoney(text: string): number | undefined {
  const s = text.trim().replace(/\s/g, "");
  if (!s) return undefined;
  const norm = /,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  const n = Number(norm);
  return Number.isFinite(n) ? Math.round(n * 100) : undefined;
}

export { fill };

/** Splits "a, b ,c" into trimmed non-empty values. */
export const splitList = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** The screen frame: vertical rhythm and a width that works in narrow admin windows. */
export function Screen({ children }: { children: React.ReactNode }) {
  return <div className="@container grid min-w-0 gap-6">{children}</div>;
}
