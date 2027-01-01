/**
 * QNB eSolutions e-Arşiv SOAP client (no dependencies: fetch + hand-written SOAP 1.1 envelopes + a
 * tiny XML reader), ported from Vamos OS `server/src/ebelge/qnb.ts`. Web-standard: no Buffer, no
 * node:crypto.
 *
 * Session: userService.wsLogin(user, password, "tr") sets a `…SESSIONID` cookie that every
 * EarsivWebService call sends. When the session drops the service answers HTTP 200 with resultCode
 * AE00990; the client logs in again once and repeats the call.
 *
 * `input` JSON fields follow QNB's API docs (faturaOlusturExt) and its code samples (faturaSorgula:
 * faturaUuid/vkn/donenBelgeFormati; faturaIptalEt: faturaUuid/vkn/faturaNo; faturaNoUret:
 * vkn/faturaSeri/islemId); the Vamos OS port verified them against QNB's test environment.
 * Document content travels as plain base64 (no gzip).
 */
import { base64ToBytes, utf8ToBase64, type FetchLike } from "../shared/http";

export type QnbEnvironment = "test" | "production";

export interface QnbEndpoints {
  login: string;
  earsiv: string;
}

export const QNB_ENDPOINTS: Readonly<Record<QnbEnvironment, QnbEndpoints>> = {
  test: {
    login: "https://connectortest.qnbesolutions.com.tr/connector/ws/userService",
    earsiv: "https://earsivtest.qnbesolutions.com.tr/earsiv/ws/EarsivWebService",
  },
  production: {
    // Derived from the test host pattern; never called during development (NOT verified).
    login: "https://connector.qnbesolutions.com.tr/connector/ws/userService",
    earsiv: "https://earsiv.qnbesolutions.com.tr/earsiv/ws/EarsivWebService",
  },
};

export interface QnbClientOptions {
  environment: QnbEnvironment;
  username: string;
  password: string;
  /** Seller VKN (10 digits) or TCKN. */
  vkn: string;
  /** 3-character invoice series defined in the QNB portal (e-Arşiv › Ayarlar). */
  series: string;
  erpCode?: string;
  branch?: string;
  register?: string;
  endpoints?: Partial<QnbEndpoints>;
  fetch?: FetchLike;
  /** Per-call timeout. Default 120 s (test faturaOlustur can take ~60 s). */
  timeoutMs?: number;
  /** The server-side session lifetime is unknown; log in again after this. Default 20 min. */
  sessionMs?: number;
  now?: () => number;
}

/** A QNB error safe to show (never contains the password). `code` is QNB's resultCode or a local one. */
export class QnbError extends Error {
  constructor(
    readonly code: string,
    readonly detail: string,
  ) {
    super(`QNB [${code}] ${detail}`);
    this.name = "QnbError";
  }
  /** "JMS connection failed" and friends: the same request usually passes seconds later. */
  get transient(): boolean {
    return /JMS connection/i.test(this.detail);
  }
}

const NS_EARSIV = "http://service.earsiv.uut.cs.com.tr/";
const NS_USER = "http://service.csap.cs.com.tr/";

// --------------------------------------------------------------- tiny XML

export const xmlText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const xmlDecode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");

/** Raw content of the first `<tag>` regardless of namespace prefix. */
export function rawTag(xml: string, name: string): string | undefined {
  const m = xml.match(new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}>)`));
  return m ? (m[1] ?? "") : undefined;
}

export const tag = (xml: string, name: string) => {
  const raw = rawTag(xml, name);
  return raw === undefined ? undefined : xmlDecode(raw).trim();
};

/** `resultExtra` entries → { key: value }. */
function extras(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  const block = rawTag(xml, "resultExtra") ?? "";
  for (const m of block.matchAll(/<(?:[\w.-]+:)?entry>([\s\S]*?)<\/(?:[\w.-]+:)?entry>/g)) {
    const k = tag(m[1]!, "key");
    if (k) out[k] = tag(m[1]!, "value") ?? "";
  }
  return out;
}

export interface QnbResult {
  code: string;
  text: string;
  extra: Record<string, string>;
  /** `belgeIcerigi` (base64) inside `<output>`, or the plain output text. */
  output?: string;
}

const isPdf = (b: Uint8Array) => b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

// ------------------------------------------------------------------ client

export class QnbClient {
  private cookie = "";
  private cookieAt = 0;
  private readonly fetch: FetchLike;
  private readonly urls: QnbEndpoints;
  private readonly now: () => number;

  constructor(private readonly o: QnbClientOptions) {
    this.fetch = o.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.urls = { ...QNB_ENDPOINTS[o.environment === "production" ? "production" : "test"], ...o.endpoints };
    this.now = o.now ?? (() => Date.now());
  }

  private get branch() {
    return this.o.branch || "DFLT";
  }
  private get register() {
    return this.o.register || "DFLT";
  }

  private async post(url: string, ns: string, body: string, cookie?: string): Promise<{ status: number; text: string; cookies: string[] }> {
    const envelope = `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ser="${ns}"><soapenv:Header/><soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`;
    let res: Response;
    try {
      res = await this.fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '""', ...(cookie ? { Cookie: cookie } : {}) },
        body: envelope,
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 120_000),
      });
    } catch (e) {
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new QnbError("connection", timeout ? "QNB did not answer in time" : "could not reach QNB");
    }
    return { status: res.status, text: await res.text(), cookies: res.headers.getSetCookie?.() ?? [] };
  }

  private static fault(text: string): QnbError | null {
    if (!/:Fault>/.test(text)) return null;
    const code = tag(text, "faultcode") ?? "fault";
    const message = (tag(text, "faultstring") ?? "QNB service error").replace(/^\[[^\]]+\]\s*/, "");
    return new QnbError(code.replace(/^\w+:/, ""), message);
  }

  async login(): Promise<void> {
    if (!this.o.username || !this.o.password) throw new QnbError("config", "QNB user name or password is missing");
    const r = await this.post(this.urls.login, NS_USER, `<ser:wsLogin><userId>${xmlText(this.o.username)}</userId><password>${xmlText(this.o.password)}</password><lang>tr</lang></ser:wsLogin>`);
    const f = QnbClient.fault(r.text);
    if (f) throw f;
    if (r.status !== 200) throw new QnbError(`http_${r.status}`, "QNB login failed");
    const cookie = r.cookies.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
    if (!/SESSIONID=/i.test(cookie)) throw new QnbError("session", "QNB returned no session cookie");
    this.cookie = cookie;
    this.cookieAt = this.now();
  }

  private sessionStale() {
    return !this.cookie || this.now() - this.cookieAt > (this.o.sessionMs ?? 20 * 60_000);
  }

  /** One EarsivWebService call; logs in when needed and once more on AE00990. */
  async call(method: string, inner: string, throwOnError = true): Promise<QnbResult> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (this.sessionStale()) await this.login();
      const r = await this.post(this.urls.earsiv, NS_EARSIV, `<ser:${method}>${inner}</ser:${method}>`, this.cookie);
      const f = QnbClient.fault(r.text);
      if (f) throw f;
      if (r.status !== 200) throw new QnbError(`http_${r.status}`, `QNB ${method} failed (HTTP ${r.status})`);
      const body = rawTag(r.text, `${method}Response`) ?? r.text;
      const ret = rawTag(body, "return") ?? "";
      const code = tag(ret, "resultCode") ?? "";
      const text = tag(ret, "resultText") ?? "";
      if (code === "AE00990" && attempt === 0) {
        this.cookie = "";
        continue;
      }
      const outRaw = rawTag(body, "output");
      const output = outRaw === undefined ? undefined : (tag(outRaw, "belgeIcerigi") ?? xmlDecode(outRaw).trim());
      if (throwOnError && code && code !== "AE00000") throw new QnbError(code, text || "QNB request failed");
      return { code, text, extra: extras(ret), ...(output !== undefined ? { output } : {}) };
    }
    throw new QnbError("AE00990", "QNB session could not be opened");
  }

  private input(o: Record<string, unknown>): string {
    return `<input>${xmlText(JSON.stringify(o))}</input>`;
  }

  /** Remaining e-Arşiv credits; QNB's "no credit record" (AE00076) counts as 0. */
  async credits(): Promise<number | null> {
    const y = await this.call("kontorBilgisiGetir", `<vknTckn>${xmlText(this.o.vkn)}</vknTckn>`, false);
    if (y.code === "AE00076") return 0;
    if (y.code && y.code !== "AE00000") throw new QnbError(y.code, y.text);
    const candidate = Object.entries(y.extra).find(([k]) => /kalan/i.test(k))?.[1] ?? y.output ?? y.text;
    const n = candidate ? Number(String(candidate).replace(/[^\d.,-]/g, "").replace(",", ".")) : NaN;
    return Number.isFinite(n) && /\d/.test(String(candidate)) ? n : null;
  }

  /** Next number of the series (reserves it; an unused number leaves a gap). */
  async nextNumber(operationId: string = crypto.randomUUID().toUpperCase()): Promise<string> {
    const y = await this.call("faturaNoUret", this.input({ vkn: this.o.vkn, faturaSeri: this.o.series, islemId: operationId }));
    const no = y.output ?? "";
    if (!/^[A-Z0-9]{3}\d{13}$/.test(no)) throw new QnbError("number", `QNB returned an invalid invoice number: ${no || "(empty)"}`);
    return no;
  }

  /**
   * faturaOlustur: the number comes from cbc:ID (numaraVerilsinMi 0), no rendering requested
   * (donenBelgeFormati 9; the PDF comes from `query`). islemId = ETTN. Does NOT recover from
   * timeouts by itself: the provider confirms by ETTN (see provider.ts).
   */
  async create(xml: string, number: string, ettn: string): Promise<{ number: string; ettn: string; url?: string }> {
    const inner =
      this.input({ islemId: ettn, vkn: this.o.vkn, sube: this.branch, kasa: this.register, ...(this.o.erpCode ? { erpKodu: this.o.erpCode } : {}), donenBelgeFormati: 9, numaraVerilsinMi: 0 }) +
      `<fatura><belgeFormati>UBL</belgeFormati><belgeIcerigi>${utf8ToBase64(xml)}</belgeIcerigi></fatura>`;
    const y = await this.call("faturaOlustur", inner);
    return { number: y.extra.faturaNo || number, ettn: (y.extra.uuid || ettn).toUpperCase(), ...(y.extra.faturaURL ? { url: y.extra.faturaURL } : {}) };
  }

  /**
   * Status (and the PDF when asked) by ETTN or 16-character number. The state comes in resultExtra
   * (`durum` / `faturaDurumu` …); a cancelled invoice carries `iptalTarihi`.
   */
  async query(ettnOrNumber: string, withPdf = false): Promise<{ state: string; text: string; pdf?: Uint8Array; extra: Record<string, string> }> {
    const key = /^[A-Z0-9]{3}\d{13}$/i.test(ettnOrNumber) ? { faturaNo: ettnOrNumber.toUpperCase() } : { faturaUuid: ettnOrNumber.toUpperCase() };
    const y = await this.call("faturaSorgula", this.input({ vkn: this.o.vkn, ...key, donenBelgeFormati: withPdf ? 3 : 9 }));
    const e = y.extra;
    let pdf: Uint8Array | undefined;
    if (y.output) {
      try {
        const bytes = base64ToBytes(y.output);
        if (isPdf(bytes)) pdf = bytes;
      } catch {
        pdf = undefined;
      }
    }
    let state = e.durum ?? e.faturaDurumu ?? e.faturaDurum ?? e.status ?? "";
    if (e.iptalTarihi) state = "IPTAL";
    if (!state) state = "OLUSTURULDU";
    return { state, text: y.text, ...(pdf ? { pdf } : {}), extra: e };
  }

  async pdf(ettn: string): Promise<Uint8Array> {
    const s = await this.query(ettn, true);
    if (!s.pdf) throw new QnbError("pdf", "QNB returned no PDF");
    return s.pdf;
  }

  /** e-Arşiv cancel. QNB's FaturaData has no reason field (an unknown field gives AE00001). */
  async cancel(ettn: string, number?: string): Promise<void> {
    await this.call("faturaIptalEt", this.input({ vkn: this.o.vkn, faturaUuid: ettn.toUpperCase(), ...(number ? { faturaNo: number } : {}) }));
  }

  /** E-mails the invoice to `address` (not to the address in the XML). */
  async email(ettn: string, address: string): Promise<void> {
    await this.call("ePostaGonder", this.input({ vkn: this.o.vkn, faturaUuid: ettn.toUpperCase() }) + `<ilaveEposta>${xmlText(address)}</ilaveEposta><tanimliEpostayaGonder>0</tanimliEpostayaGonder>`);
  }

  /** Whether a VKN/TCKN is a registered GİB e-Fatura user. */
  async isEInvoiceUser(taxNumber: string): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (this.sessionStale()) await this.login();
      const r = await this.post(this.urls.earsiv, NS_EARSIV, `<ser:efaturaKullanicisi><vergiTcKimlikNo>${xmlText(taxNumber)}</vergiTcKimlikNo></ser:efaturaKullanicisi>`, this.cookie);
      const f = QnbClient.fault(r.text);
      if (f) throw f;
      const ret = tag(rawTag(r.text, "efaturaKullanicisiResponse") ?? "", "return") ?? "";
      if (ret === "true" || ret === "false") return ret === "true";
      if (/AE00990/.test(r.text) && attempt === 0) {
        this.cookie = "";
        continue;
      }
      throw new QnbError("e-invoice-user", "could not read the e-Fatura user answer");
    }
    throw new QnbError("AE00990", "QNB session could not be opened");
  }
}
