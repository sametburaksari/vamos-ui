// Shared test helpers (fictional data). Imported by *.test.ts(x) files only.
import { memoryStore } from "@vamos-ui/react/data";
import { createAdminApi, type AdminExtension } from "@vamos-ui/builder/server";
import { AdminApiError, createAdminClient, type MailMessage } from "@vamos-ui/builder";
import type { OrderBuyer, PaidOrder, Quote } from "@vamos-ui/react/commerce";

export const ORIGIN = "https://shop.example";
export const BASE = `${ORIGIN}/admin/api`;

/** The admin API with memoryStore, a fixed clock and a browser-like client (cookie jar). */
export function adminHarness(exts: AdminExtension[] | ((now: () => Date) => AdminExtension[]), start = "2026-12-07T09:00:00Z") {
  let t = Date.parse(start);
  const now = () => new Date(t);
  const extensions = typeof exts === "function" ? exts(now) : exts;
  const store = memoryStore();
  const mail: MailMessage[] = [];
  const errors: unknown[] = [];
  const api = createAdminApi({ store, mailer: { send: async (m) => void mail.push(m) }, auth: { iterations: 1000 }, trustProxy: true, now, onError: (e) => errors.push(e), extensions });
  const browser = () => {
    const jar = new Map<string, string>();
    const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set("origin", ORIGIN);
      headers.set("sec-fetch-site", "same-origin");
      headers.set("x-real-ip", "203.0.113.5");
      if (jar.size) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
      const res = await api(new Request(input, { ...init, headers }));
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(";");
        const [k, v] = pair!.split("=");
        if (/Max-Age=0/.test(c)) jar.delete(k!);
        else jar.set(k!, v!);
      }
      return res;
    }) as typeof fetch;
    return { client: createAdminClient(BASE, fetchImpl), fetch: fetchImpl };
  };
  return { api, store, mail, errors, browser, now, tick: (ms: number) => void (t += ms), set: (iso: string) => void (t = Date.parse(iso)) };
}

export async function failOf(p: Promise<unknown>): Promise<{ status: number; code: string; message?: string; issues?: unknown }> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AdminApiError) return { status: e.status, code: e.code, message: e.message, ...(e.issues ? { issues: e.issues } : {}) };
    throw e;
  }
  return { status: 200, code: "ok" };
}

export const tokenFrom = (text: string) => /token=([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? "";

export const buyer = (email = "ada.yilmaz@example.com"): OrderBuyer => ({ name: "Ada", surname: "Yılmaz", email, phone: "+905550000000", address: "Örnek Sok. 1", city: "İzmir", district: "Konak", country: "Turkey" });

export function paidOrder(id: string, quote: Quote, at: string, o: { email?: string; provider?: "iyzico" | "paytr" } = {}): PaidOrder {
  return { v: 1, id, createdAt: at, locale: "tr", quote, buyer: buyer(o.email), paidAt: at, provider: o.provider ?? "iyzico", paymentId: `pay${id.replace(/\W/g, "")}`, paidPrice: String(quote.total / 100) };
}
