// Maintenance mode at the HTTP level: decide whether a request gets the maintenance answer and
// shape that answer as `503 Service Unavailable` with `Retry-After` (so search engines keep the
// pages indexed and come back later). Admin paths, signed-in editors and valid draft-preview links
// pass through unchanged. Web-standard APIs only (works in Next.js middleware, Workers, Node).

import type { DataStore } from "@vamos-ui/react/data";
import { settingsRepo } from "../repo/site";
import type { SiteSettings } from "../model/schemas";
import { verifyPreviewToken } from "./preview";

/** Seconds a client is told to wait before retrying (one hour). */
export const MAINTENANCE_RETRY_AFTER = 3600;

export interface MaintenanceGateOptions {
  /** Admin UI + API base; requests below it are never blocked. Default "/admin". */
  adminPath?: string;
  /** Secret for `?preview=` tokens; a valid token passes (draft preview during maintenance). */
  previewSecret?: string;
  /** True when a signed-in admin user is looking; they see the live site. */
  isEditor?: () => boolean | Promise<boolean>;
  /** Extra paths that stay reachable (payment callbacks, media, health checks). */
  exempt?: (pathname: string) => boolean;
  /** `Retry-After` seconds. Default {@link MAINTENANCE_RETRY_AFTER}. */
  retryAfter?: number;
  now?: Date;
  /** Already loaded settings (skips the store read). */
  settings?: SiteSettings | null;
}

export type MaintenanceGate = { active: false } | { active: true; retryAfter: number; settings: SiteSettings };

function under(pathname: string, base: string): boolean {
  const b = `/${base.replace(/^\/+|\/+$/g, "")}`;
  return b === "/" ? true : pathname === b || pathname.startsWith(`${b}/`);
}

/**
 * Whether `request` should get the maintenance answer.
 *
 * ```ts
 * const gate = await maintenanceGate(store, req, { previewSecret, isEditor: () => hasSession(req) });
 * if (gate.active) return maintenanceResponse(html, gate.retryAfter);
 * ```
 */
export async function maintenanceGate(store: DataStore, request: Request | URL | string, opts: MaintenanceGateOptions = {}): Promise<MaintenanceGate> {
  const settings = opts.settings !== undefined ? opts.settings : await settingsRepo(store).get();
  if (!settings?.maintenance.enabled) return { active: false };
  const url = new URL(typeof request === "string" ? request : request instanceof URL ? request.href : request.url);
  const path = url.pathname;
  if (under(path, opts.adminPath ?? "/admin") || path.startsWith("/_next/") || opts.exempt?.(path)) return { active: false };
  const token = url.searchParams.get("preview");
  if (token && opts.previewSecret && (await verifyPreviewToken(opts.previewSecret, token, { ...(opts.now ? { now: opts.now } : {}) }))) return { active: false };
  if (opts.isEditor && (await opts.isEditor())) return { active: false };
  return { active: true, retryAfter: opts.retryAfter ?? MAINTENANCE_RETRY_AFTER, settings };
}

/** `Retry-After` + `Cache-Control: no-store` (a CDN must not keep the maintenance page). */
export function maintenanceHeaders(retryAfter: number = MAINTENANCE_RETRY_AFTER, init?: HeadersInit): Headers {
  const h = new Headers(init);
  h.set("retry-after", String(Math.max(0, Math.round(retryAfter))));
  h.set("cache-control", "no-store");
  return h;
}

/**
 * The maintenance answer: `503` with `Retry-After`. Pass the rendered maintenance page (a body or a
 * `Response` whose body and headers are reused, e.g. the site's own maintenance route).
 */
export function maintenanceResponse(body: BodyInit | Response | null, retryAfter: number = MAINTENANCE_RETRY_AFTER): Response {
  if (body instanceof Response) {
    // fetch() already decoded the body: the length and encoding of the original no longer apply.
    const headers = maintenanceHeaders(retryAfter, body.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    return new Response(body.body, { status: 503, statusText: "Service Unavailable", headers });
  }
  const headers = maintenanceHeaders(retryAfter);
  if (typeof body === "string" && !headers.has("content-type")) headers.set("content-type", "text/html; charset=utf-8");
  return new Response(body, { status: 503, statusText: "Service Unavailable", headers });
}
