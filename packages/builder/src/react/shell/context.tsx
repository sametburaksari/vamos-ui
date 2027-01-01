"use client";
// Admin-wide state shared by every screen: API client, session, strings, router helpers.

import * as React from "react";
import { formatMessage } from "@vamos-ui/react";
import type { BlockRegistry } from "@vamos-ui/react/blocks/schema";
import type { MediaAdapter } from "@vamos-ui/react/media";
import { AdminApiError, type AdminClient, type SessionInfo } from "../../api/client";
import { messagesFor } from "../../i18n";
import type { AdminScreenProps, AdminUiExtension } from "./extension";
import type { ShellMessages } from "./messages";
import { adminHref } from "./router";

export interface AdminContextValue {
  client: AdminClient;
  session: SessionInfo;
  /** Re-reads the session (after login, logout, role changes). */
  refreshSession: () => Promise<SessionInfo>;
  locale: string;
  setLocale: (locale: string) => void;
  m: ShellMessages;
  /** Fills `{name}` / ICU plural placeholders for the current locale. */
  f: (template: string, vars?: Record<string, unknown>) => string;
  basePath: string;
  /** `href("pages")` → `/admin/pages`. */
  href: (rel?: string) => string;
  navigate: AdminScreenProps["navigate"];
  query: URLSearchParams;
  can: (permission: string) => boolean;
  registry: BlockRegistry;
  components?: Record<string, React.ComponentType<any>>;
  extensions: AdminUiExtension[];
  /** Kit media adapter over the admin API (undefined when the site has no blob store). */
  media?: MediaAdapter;
  /** Localized text for an API error (falls back to its message). */
  errorText: (e: unknown) => string;
}

const Ctx = React.createContext<AdminContextValue | null>(null);
export const AdminContextProvider = Ctx.Provider;

export function useAdmin(): AdminContextValue {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("useAdmin() must be used inside <AdminApp>.");
  return v;
}

export function hasPermission(session: SessionInfo, permission: string): boolean {
  return session.permissions.includes("*") || session.permissions.includes(permission);
}

export function makeErrorText(locale: string, fallback: string) {
  const errors = messagesFor(locale).errors as Record<string, string>;
  return (e: unknown): string => {
    if (e instanceof AdminApiError) {
      if (e.code === "validation_failed" && e.issues?.length) return `${errors.validation_failed} ${e.issues.map((i) => i.message).join(" ")}`;
      return errors[e.code] ?? e.message;
    }
    if (e instanceof Error && e.message) return e.message;
    return fallback;
  };
}

export function makeFormatter(locale: string) {
  return (template: string, vars: Record<string, unknown> = {}) => formatMessage(template, vars, locale);
}

export { adminHref };

/** Field errors keyed by path ("slugs.en" → message) from a `validation_failed` error. */
export function fieldIssues(e: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (e instanceof AdminApiError) for (const i of e.issues ?? []) out[i.path] ??= i.message;
  return out;
}
