/**
 * In-process fake of the QNB e-Arşiv SOAP endpoints `qnbEarsiv` calls (wsLogin, faturaNoUret,
 * faturaOlustur, faturaSorgula, faturaIptalEt, ePostaGonder, efaturaKullanicisi,
 * kontorBilgisiGetir), for tests and demos. It mimics the behaviours seen on QNB's test
 * environment: AE00990 when the session cookie is missing, AE00999 timeouts after the invoice was
 * created, transient "JMS connection failed", and the refusal of a TCKN buyer without e-mail.
 * Result codes other than AE00000/AE00990/AE00999 are invented here (prefixed FAKE_).
 *
 * ```ts
 * const fake = createQnbFake();
 * const invoices = qnbEarsiv({ ...options, fetch: fake.fetch });
 * fake.failNext("faturaOlustur", "timeout-after-create");
 * ```
 */
import { base64ToUtf8, bytesToBase64 } from "../shared/http";
import { rawTag, tag, xmlText } from "./client";

export type QnbFakeFault = "timeout-after-create" | "timeout" | "jms" | "http-500";

export interface QnbFakeInvoice {
  ettn: string;
  number: string;
  xml: string;
  cancelled: boolean;
  cancelledAt?: string;
}

export interface QnbFake {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  invoices: Map<string, QnbFakeInvoice>;
  emails: { ettn: string; address: string }[];
  /** SOAP method names in call order ("wsLogin", "faturaOlustur" …). */
  calls: string[];
  failNext(method: string, fault: QnbFakeFault, times?: number): void;
  /** Drops the session so the next call answers AE00990. */
  expireSession(): void;
}

const PDF = new TextEncoder().encode("%PDF-1.4\n% fake e-Arsiv invoice\n%%EOF\n");

export function createQnbFake(opts: { eInvoiceUsers?: string[]; credits?: number; now?: () => Date } = {}): QnbFake {
  const invoices = new Map<string, QnbFakeInvoice>();
  const emails: { ettn: string; address: string }[] = [];
  const calls: string[] = [];
  const faults: { method: string; fault: QnbFakeFault }[] = [];
  const sequences = new Map<string, number>();
  let session = "";
  let logins = 0;
  const now = opts.now ?? (() => new Date());

  const envelope = (method: string, inner: string) =>
    `<?xml version="1.0" encoding="UTF-8"?><S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/"><S:Body><ns2:${method}Response xmlns:ns2="http://service.earsiv.uut.cs.com.tr/">${inner}</ns2:${method}Response></S:Body></S:Envelope>`;
  const result = (method: string, code: string, text: string, extra: Record<string, string> = {}, output?: string) =>
    new Response(
      envelope(
        method,
        `<return><resultCode>${code}</resultCode><resultText>${xmlText(text)}</resultText><resultExtra>${Object.entries(extra)
          .map(([k, v]) => `<entry><key>${xmlText(k)}</key><value>${xmlText(v)}</value></entry>`)
          .join("")}</resultExtra></return>${output !== undefined ? `<output>${output}</output>` : ""}`,
      ),
      { status: 200, headers: { "content-type": "text/xml; charset=utf-8" } },
    );
  const fault = (text: string) =>
    new Response(`<S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/"><S:Body><S:Fault><faultcode>S:Server</faultcode><faultstring>${xmlText(text)}</faultstring></S:Fault></S:Body></S:Envelope>`, { status: 500, headers: { "content-type": "text/xml" } });

  const ok = (method: string, extra: Record<string, string> = {}, output?: string) => result(method, "AE00000", "İşlem başarılı", extra, output);

  async function handle(request: Request): Promise<Response> {
    const body = await request.text();
    const method = /<ser:(\w+)>/.exec(body)?.[1] ?? "";
    calls.push(method);
    const url = new URL(request.url);

    if (method === "wsLogin") {
      const user = tag(body, "userId") ?? "";
      const password = tag(body, "password") ?? "";
      if (!user || !password || /invalid/i.test(user) || /invalid/i.test(password)) return fault("[AE00003] Kullanıcı adı veya şifre hatalı");
      logins += 1;
      session = `fake-session-${logins}`;
      return new Response(envelope("wsLogin", "<return>true</return>"), { status: 200, headers: { "content-type": "text/xml", "set-cookie": `CSAPSESSIONID=${session}; Path=/; HttpOnly` } });
    }
    if (!/earsiv/i.test(url.pathname)) return new Response("not found", { status: 404 });
    const cookie = request.headers.get("cookie") ?? "";
    if (!session || !cookie.includes(`CSAPSESSIONID=${session}`)) return result(method, "AE00990", "Giriş yapmalısınız");

    const f = faults.findIndex((x) => x.method === method);
    const injected = f >= 0 ? faults.splice(f, 1)[0]!.fault : null;
    if (injected === "http-500") return new Response("boom", { status: 500 });
    if (injected === "jms") return result(method, "AE00500", "JMS connection failed");
    if (injected === "timeout") return result(method, "AE00999", "İstek zaman aşımı");

    let input: Record<string, unknown> = {};
    const rawInput = tag(body, "input");
    if (rawInput) {
      try {
        input = JSON.parse(rawInput) as Record<string, unknown>;
      } catch {
        return result(method, "FAKE_INPUT", "input JSON okunamadı");
      }
    }

    switch (method) {
      case "faturaNoUret": {
        const series = String(input.faturaSeri ?? "");
        const year = now().getUTCFullYear();
        const n = (sequences.get(series) ?? 0) + 1;
        sequences.set(series, n);
        return ok(method, {}, `${series}${year}${String(n).padStart(9, "0")}`);
      }
      case "faturaOlustur": {
        const content = tag(rawTag(body, "fatura") ?? "", "belgeIcerigi") ?? "";
        const xml = base64ToUtf8(content);
        const number = tag(xml, "ID") ?? "";
        const ettn = (tag(xml, "UUID") ?? "").toUpperCase();
        if (ettn !== String(input.islemId ?? "").toUpperCase()) return result(method, "FAKE_ISLEM_ID", "islemId ile UUID uyuşmuyor");
        if (invoices.has(ettn)) return result(method, "FAKE_DUPLICATE", "Bu UUID ile fatura zaten var");
        const customer = rawTag(xml, "AccountingCustomerParty") ?? "";
        if (/schemeID="TCKN"/.test(customer) && !tag(customer, "ElectronicMail")) return result(method, "FAKE_EMAIL", "TCKN'li alıcı için e-posta zorunludur");
        if (!/Gönderim Şekli: (ELEKTRONIK|KAGIT)/.test(xml)) return result(method, "FAKE_GONDERIM", "Gönderim şekli notu eksik");
        invoices.set(ettn, { ettn, number, xml, cancelled: false });
        if (injected === "timeout-after-create") return result(method, "AE00999", "İstek zaman aşımı");
        return ok(method, { faturaNo: number, uuid: ettn, faturaURL: `https://earsiv.fake.invalid/fatura/${ettn}` });
      }
      case "faturaSorgula": {
        const uuid = String(input.faturaUuid ?? "").toUpperCase();
        const no = String(input.faturaNo ?? "").toUpperCase();
        const inv = uuid ? invoices.get(uuid) : [...invoices.values()].find((i) => i.number === no);
        if (!inv) return result(method, "FAKE_NOT_FOUND", "Fatura bulunamadı");
        const extra: Record<string, string> = { faturaNo: inv.number, uuid: inv.ettn, durum: inv.cancelled ? "IPTAL" : "ONAYLANDI", faturaURL: `https://earsiv.fake.invalid/fatura/${inv.ettn}` };
        if (inv.cancelledAt) extra.iptalTarihi = inv.cancelledAt;
        return ok(method, extra, Number(input.donenBelgeFormati) === 3 ? `<belgeIcerigi>${bytesToBase64(PDF)}</belgeIcerigi>` : undefined);
      }
      case "faturaIptalEt": {
        const inv = invoices.get(String(input.faturaUuid ?? "").toUpperCase());
        if (!inv) return result(method, "FAKE_NOT_FOUND", "Fatura bulunamadı");
        if (inv.cancelled) return result(method, "FAKE_ALREADY_CANCELLED", "Fatura zaten iptal edilmiş");
        inv.cancelled = true;
        inv.cancelledAt = now().toISOString().slice(0, 10);
        return ok(method);
      }
      case "ePostaGonder": {
        const ettn = String(input.faturaUuid ?? "").toUpperCase();
        if (!invoices.has(ettn)) return result(method, "FAKE_NOT_FOUND", "Fatura bulunamadı");
        emails.push({ ettn, address: tag(body, "ilaveEposta") ?? "" });
        return ok(method);
      }
      case "efaturaKullanicisi": {
        const n = tag(body, "vergiTcKimlikNo") ?? "";
        return new Response(envelope(method, `<return>${(opts.eInvoiceUsers ?? []).includes(n)}</return>`), { status: 200, headers: { "content-type": "text/xml" } });
      }
      case "kontorBilgisiGetir":
        return ok(method, { kalanKontor: String(opts.credits ?? 100) });
      default:
        return fault(`unknown method ${method}`);
    }
  }

  return {
    fetch: async (input, init) => handle(new Request(input, init)),
    invoices,
    emails,
    calls,
    failNext(method, f, times = 1) {
      for (let i = 0; i < times; i++) faults.push({ method, fault: f });
    },
    expireSession() {
      session = "";
    },
  };
}
