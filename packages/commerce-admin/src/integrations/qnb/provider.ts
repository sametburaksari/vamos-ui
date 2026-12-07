/**
 * `qnbEarsiv(options)`: the store's `InvoiceProvider` over QNB eSolutions e-Arşiv.
 *
 * issue(order):
 *   1. A deterministic ETTN per order (SHA-256 of VKN + order id + revision, UUID v4 layout), so
 *      the same order can never produce two invoices, even across processes.
 *   2. Known locally (`store`) → returned as is; a `pending` one is re-checked at QNB first.
 *      Unknown locally → QNB is asked by ETTN (an earlier process may have created it).
 *   3. Number from QNB (`faturaNoUret`), UBL from the quote (`linesFromQuote`, `buyerParty`).
 *   4. `faturaOlustur`. The test environment can wait ~60 s and answer AE00999 (timeout) although
 *      the invoice exists; any timeout/connection failure and "JMS connection failed" is confirmed
 *      by querying the ETTN. Not found after a JMS failure → retried; still unknown after a
 *      timeout → stored and returned as `pending` (the next `issue`/`get` confirms or retries).
 *   QNB e-mails the invoice itself when the XML carries the buyer's e-mail (it always does here;
 *   a TCKN buyer without e-mail is refused before calling QNB, as QNB would reject it).
 *
 * cancel(): `faturaIptalEt` (same-day cancel verified on the test environment; GİB's later-cancel
 * rules are not enforced here). After a cancel, `issue` for the same order creates a new invoice
 * (revision + 1, new ETTN).
 *
 * Only e-Arşiv: a seller that is a registered e-Fatura user must send e-Fatura to e-Fatura users;
 * that flow (QNB connectorService) is not ported and `kind: "e-fatura"` throws.
 */
import { memoryStore, type DataStore } from "@vamos-ui/react/data";
import type { InvoiceProvider, IssuedInvoice, StoredOrder } from "@vamos-ui/react/commerce/server";
import { IntegrationError } from "../shared/errors";
import { defaultSleep, type FetchLike, type Sleep } from "../shared/http";
import { QnbClient, QnbError, type QnbEndpoints, type QnbEnvironment } from "./client";
import { buyerParty, buyerProblems, linesFromQuote } from "./order";
import { earsivUbl, UblValidationError, type UblAddress, type UblCurrency, type UblParty } from "./ubl";

export interface QnbSeller {
  /** Registered company title (ticari unvan). */
  name: string;
  taxOffice: string;
  address: UblAddress;
  email?: string;
  phone?: string;
  web?: string;
}

export interface QnbEarsivOptions {
  /** "test" (default) or "production". Env: QNB_EARSIV_ENV. */
  environment?: QnbEnvironment;
  /** e-Arşiv portal user. Env: QNB_EARSIV_USERNAME. */
  username: string;
  /** Env: QNB_EARSIV_PASSWORD. Never logged or stored. */
  password: string;
  /** Seller VKN (10 digits; 11 for a sole trader's TCKN). Env: QNB_EARSIV_VKN. */
  vkn: string;
  /** 3-character series defined in the QNB portal. Env: QNB_EARSIV_SERIES. */
  series: string;
  /** Env: QNB_EARSIV_ERP_CODE. */
  erpCode?: string;
  branch?: string;
  register?: string;
  seller: QnbSeller;
  /** Keeps issued invoices (collection `qnb_earsiv`). Default: memory (idempotency then also relies on QNB lookups). */
  store?: DataStore;
  /** TRY per unit for USD/EUR/GBP orders (e.g. the TCMB rate of the day). Required for non-TRY quotes. */
  exchangeRate?: (currency: string, date: string) => Promise<number>;
  /** Used when an order has no district. */
  fallbackDistrict?: string;
  /** Product line unit. Default "adet". */
  unit?: string;
  shippingName?: string;
  shippingVatRate?: number;
  /** "ELEKTRONIK" (default) or "KAGIT". */
  delivery?: "ELEKTRONIK" | "KAGIT";
  /** Extra notes on every invoice. */
  notes?: string[];
  endpoints?: Partial<QnbEndpoints>;
  fetch?: FetchLike;
  now?: () => Date;
  sleep?: Sleep;
  /** Retries after "JMS connection failed". Default 2. */
  transientRetries?: number;
  /** Pause between those retries and between ETTN confirmations. Default 3 s. */
  retryDelayMs?: number;
  /** ETTN look-ups after a timeout. Default 3. */
  confirmAttempts?: number;
  /** Per-call timeout. Default 120 s. */
  timeoutMs?: number;
}

/** Reads the credential options from environment variables (seller details still come from you). */
export function qnbEarsivEnv(env: Record<string, string | undefined>): Pick<QnbEarsivOptions, "environment" | "username" | "password" | "vkn" | "series" | "erpCode"> {
  const e = env.QNB_EARSIV_ENV?.trim().toLowerCase();
  return {
    environment: e === "production" || e === "live" || e === "canli" ? "production" : "test",
    username: env.QNB_EARSIV_USERNAME ?? "",
    password: env.QNB_EARSIV_PASSWORD ?? "",
    vkn: env.QNB_EARSIV_VKN ?? "",
    series: env.QNB_EARSIV_SERIES ?? "",
    ...(env.QNB_EARSIV_ERP_CODE ? { erpCode: env.QNB_EARSIV_ERP_CODE } : {}),
  };
}

export const QNB_EARSIV_COLLECTION = "qnb_earsiv";

interface InvoiceRecord {
  orderId: string;
  revision: number;
  invoice: IssuedInvoice;
}

export type QnbEarsivProvider = InvoiceProvider & {
  readonly client: QnbClient;
  /** The XML `issue` would send for an order with this number and ETTN (no QNB call). */
  buildXml(order: StoredOrder, ids: { number: string; ettn: string; note?: string }): Promise<string>;
  /** Sends the invoice to another address (the XML address already gets it from QNB). */
  sendEmail(invoiceId: string, address: string): Promise<void>;
  /** Remaining e-Arşiv credits. */
  credits(): Promise<number | null>;
  /** The deterministic ETTN of an order revision. */
  ettnFor(orderId: string, revision?: number): Promise<string>;
};

const PROVIDER = "qnb-earsiv";

function toIntegrationError(e: unknown): unknown {
  if (e instanceof UblValidationError) return new IntegrationError("validation", e.message, { provider: PROVIDER });
  if (!(e instanceof QnbError)) return e;
  const code =
    e.code === "connection" || e.code === "AE00999"
      ? "timeout"
      : e.code === "config"
        ? "config"
        : e.code === "AE00990" || e.code === "session" || e.code === "http_401"
          ? "auth_invalid"
          : /^http_5/.test(e.code)
            ? "upstream"
            : e.transient
              ? "upstream"
              : "validation";
  return new IntegrationError(code, e.message, { provider: PROVIDER, providerCode: e.code, retryable: code === "timeout" || code === "upstream" });
}

/** Istanbul date/time (UTC+3, no DST since 2016). */
function istanbul(d: Date): { date: string; time: string } {
  const s = new Date(d.getTime() + 3 * 3_600_000).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 19) };
}

export function qnbEarsiv(o: QnbEarsivOptions): QnbEarsivProvider {
  if (!/^\d{10,11}$/.test(o.vkn ?? "")) throw new IntegrationError("config", "qnb-earsiv: vkn must be 10 or 11 digits (QNB_EARSIV_VKN)", { provider: PROVIDER });
  if (!/^[A-Z0-9]{3}$/.test(o.series ?? "")) throw new IntegrationError("config", "qnb-earsiv: series must be 3 upper-case characters (QNB_EARSIV_SERIES)", { provider: PROVIDER });
  if (!o.username || !o.password) throw new IntegrationError("config", "qnb-earsiv: username and password are required (QNB_EARSIV_USERNAME / QNB_EARSIV_PASSWORD)", { provider: PROVIDER });
  if (!o.seller?.name || !o.seller.taxOffice || !o.seller.address?.city || !o.seller.address?.district) {
    throw new IntegrationError("config", "qnb-earsiv: seller name, taxOffice, address.city and address.district are required", { provider: PROVIDER });
  }
  const store = o.store ?? memoryStore();
  const now = o.now ?? (() => new Date());
  const sleep = o.sleep ?? defaultSleep;
  const retryDelay = o.retryDelayMs ?? 3000;
  const client = new QnbClient({
    environment: o.environment ?? "test",
    username: o.username,
    password: o.password,
    vkn: o.vkn,
    series: o.series,
    ...(o.erpCode ? { erpCode: o.erpCode } : {}),
    ...(o.branch ? { branch: o.branch } : {}),
    ...(o.register ? { register: o.register } : {}),
    ...(o.endpoints ? { endpoints: o.endpoints } : {}),
    ...(o.fetch ? { fetch: o.fetch } : {}),
    ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}),
    now: () => now().getTime(),
  });
  const seller: UblParty = { id: o.vkn, idType: o.vkn.length === 11 ? "TCKN" : "VKN", name: o.seller.name, taxOffice: o.seller.taxOffice, address: o.seller.address, ...(o.seller.email ? { email: o.seller.email } : {}), ...(o.seller.phone ? { phone: o.seller.phone } : {}), ...(o.seller.web ? { web: o.seller.web } : {}) };
  if (seller.idType === "TCKN") {
    const parts = o.seller.name.trim().split(/\s+/);
    seller.lastName = parts.pop();
    seller.firstName = parts.join(" ");
  }

  async function ettnFor(orderId: string, revision = 0): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`qnb-earsiv|${o.vkn}|${orderId}|${revision}`)));
    const b = digest.slice(0, 16);
    b[6] = (b[6]! & 0x0f) | 0x40;
    b[8] = (b[8]! & 0x3f) | 0x80;
    const hex = [...b].map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  const recordKey = (orderId: string) => `order|${orderId}`;
  const ettnKey = (ettn: string) => `ettn|${ettn.toUpperCase()}`;

  async function save(rec: InvoiceRecord): Promise<void> {
    await store.put(QNB_EARSIV_COLLECTION, recordKey(rec.orderId), rec);
    await store.put(QNB_EARSIV_COLLECTION, ettnKey(rec.invoice.id), rec.orderId);
  }

  async function recordByEttn(ettn: string): Promise<InvoiceRecord | null> {
    const orderId = (await store.get<string>(QNB_EARSIV_COLLECTION, ettnKey(ettn)))?.value;
    return orderId ? ((await store.get<InvoiceRecord>(QNB_EARSIV_COLLECTION, recordKey(orderId)))?.value ?? null) : null;
  }

  /** The invoice at QNB, or null when QNB does not know the ETTN. Transport failures throw. */
  async function lookup(ettn: string): Promise<{ number: string; state: string; url?: string } | null> {
    try {
      const s = await client.query(ettn);
      return { number: s.extra.faturaNo ?? "", state: s.state, ...(s.extra.faturaURL ? { url: s.extra.faturaURL } : {}) };
    } catch (e) {
      if (e instanceof QnbError && (e.code === "connection" || /^http_/.test(e.code) || e.code === "AE00990" || e.code === "session" || e.code === "config")) throw e;
      if (e instanceof QnbError && e.code === "AE00281") throw e; // stored but failed validation: show the real cause
      return null;
    }
  }

  async function buildXml(order: StoredOrder, ids: { number: string; ettn: string; note?: string }): Promise<string> {
    const buyer = buyerParty(order.buyer, { ...(o.fallbackDistrict ? { fallbackDistrict: o.fallbackDistrict } : {}) });
    const problems = buyerProblems(buyer);
    if (problems.length) throw new UblValidationError(problems);
    const currency = order.quote.currency.toUpperCase();
    if (!["TRY", "USD", "EUR", "GBP"].includes(currency)) throw new UblValidationError([`currency ${currency} (TRY, USD, EUR or GBP)`]);
    const { date, time } = istanbul(now());
    let exchangeRate: number | undefined;
    if (currency !== "TRY") {
      if (!o.exchangeRate) throw new IntegrationError("config", `qnb-earsiv: a ${currency} order needs the exchangeRate option`, { provider: PROVIDER });
      exchangeRate = await o.exchangeRate(currency, date);
    }
    return earsivUbl({
      number: ids.number,
      ettn: ids.ettn,
      date,
      time,
      currency: currency as UblCurrency,
      ...(exchangeRate ? { exchangeRate } : {}),
      seller,
      buyer,
      lines: linesFromQuote(order.quote, { ...(o.unit ? { unit: o.unit } : {}), ...(o.shippingName ? { shippingName: o.shippingName } : {}), ...(o.shippingVatRate !== undefined ? { shippingVatRate: o.shippingVatRate } : {}) }),
      notes: [`Sipariş No: ${order.id}`, ...(o.notes ?? []), ...(ids.note ? [ids.note] : [])],
      delivery: o.delivery ?? "ELEKTRONIK",
    }).xml;
  }

  /** faturaOlustur with the timeout / JMS recovery; null = still unknown (pending). */
  async function createConfirmed(xml: string, number: string, ettn: string): Promise<{ number: string; url?: string } | null> {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await client.create(xml, number, ettn);
        return { number: r.number, ...(r.url ? { url: r.url } : {}) };
      } catch (e) {
        if (!(e instanceof QnbError)) throw e;
        const timeoutLike = e.code === "AE00999" || e.code === "connection" || /^http_5/.test(e.code);
        if (!timeoutLike && !e.transient) throw e;
        const confirms = Math.max(1, o.confirmAttempts ?? 3);
        for (let c = 0; c < confirms; c++) {
          let found: Awaited<ReturnType<typeof lookup>> = null;
          try {
            found = await lookup(ettn);
          } catch (e2) {
            if (e2 instanceof QnbError && e2.code === "AE00281") throw e2;
          }
          if (found) return { number: found.number || number, ...(found.url ? { url: found.url } : {}) };
          if (c < confirms - 1) await sleep(retryDelay);
        }
        if (e.transient && attempt < (o.transientRetries ?? 2)) {
          await sleep(retryDelay);
          continue;
        }
        if (timeoutLike) return null;
        throw e;
      }
    }
  }

  async function issueOnce(order: StoredOrder, note?: string): Promise<IssuedInvoice> {
    const existing = (await store.get<InvoiceRecord>(QNB_EARSIV_COLLECTION, recordKey(order.id)))?.value ?? null;
    if (existing && existing.invoice.status === "issued") return existing.invoice;
    const revision = existing ? (existing.invoice.status === "cancelled" ? existing.revision + 1 : existing.revision) : 0;
    const ettn = existing && existing.invoice.status !== "cancelled" ? existing.invoice.id : await ettnFor(order.id, revision);
    const issuedAt = now().toISOString();

    const remote = await lookup(ettn);
    if (remote) {
      const invoice: IssuedInvoice = { id: ettn, number: remote.number || existing?.invoice.number || "", kind: "e-arsiv", issuedAt: existing?.invoice.issuedAt ?? issuedAt, total: order.quote.total, status: remote.state === "IPTAL" ? "cancelled" : "issued", ...(remote.url ? { pdfUrl: remote.url } : {}) };
      await save({ orderId: order.id, revision, invoice });
      return invoice;
    }
    const number = existing?.invoice.number || (await client.nextNumber(ettn));
    const xml = await buildXml(order, { number, ettn, ...(note ? { note } : {}) });
    const created = await createConfirmed(xml, number, ettn);
    const invoice: IssuedInvoice = created
      ? { id: ettn, number: created.number, kind: "e-arsiv", issuedAt, total: order.quote.total, status: "issued", ...(created.url ? { pdfUrl: created.url } : {}) }
      : { id: ettn, number, kind: "e-arsiv", issuedAt, total: order.quote.total, status: "pending", message: "QNB timed out; the invoice is confirmed on the next issue/get" };
    await save({ orderId: order.id, revision, invoice });
    return invoice;
  }

  const provider: QnbEarsivProvider = {
    id: PROVIDER,
    client,
    ettnFor,
    buildXml: async (order, ids) => {
      try {
        return await buildXml(order, ids);
      } catch (e) {
        throw toIntegrationError(e);
      }
    },

    async issue({ order, kind, note }) {
      if (kind === "e-fatura") throw new IntegrationError("config", "qnb-earsiv issues e-Arşiv only; e-Fatura is not supported", { provider: PROVIDER });
      try {
        return await issueOnce(order, note);
      } catch (e) {
        throw toIntegrationError(e);
      }
    },

    async cancel(invoiceId) {
      const ettn = invoiceId.toUpperCase();
      const rec = await recordByEttn(ettn);
      try {
        await client.cancel(ettn, rec?.invoice.number || undefined);
      } catch (e) {
        throw toIntegrationError(e);
      }
      const invoice: IssuedInvoice = { ...(rec?.invoice ?? { id: ettn, number: "", kind: "e-arsiv", issuedAt: now().toISOString(), total: 0 }), status: "cancelled" };
      if (rec) await save({ ...rec, invoice });
      return invoice;
    },

    async getPdf(invoiceId) {
      try {
        return await client.pdf(invoiceId.toUpperCase());
      } catch (e) {
        throw toIntegrationError(e);
      }
    },

    async get(invoiceId) {
      const ettn = invoiceId.toUpperCase();
      const rec = await recordByEttn(ettn);
      let remote: Awaited<ReturnType<typeof lookup>>;
      try {
        remote = await lookup(ettn);
      } catch (e) {
        throw toIntegrationError(e);
      }
      if (!remote) return rec?.invoice ?? null;
      // `total` is only known for invoices this store issued (QNB's query does not return it).
      const invoice: IssuedInvoice = { ...(rec?.invoice ?? { id: ettn, number: remote.number, kind: "e-arsiv", issuedAt: "", total: 0 }), number: remote.number || rec?.invoice.number || "", status: remote.state === "IPTAL" ? "cancelled" : "issued", ...(remote.url ? { pdfUrl: remote.url } : {}) };
      delete invoice.message;
      if (rec) await save({ ...rec, invoice });
      return invoice;
    },

    async isEInvoiceUser(taxNumber) {
      try {
        return await client.isEInvoiceUser(taxNumber);
      } catch (e) {
        throw toIntegrationError(e);
      }
    },

    async sendEmail(invoiceId, address) {
      try {
        await client.email(invoiceId.toUpperCase(), address);
      } catch (e) {
        throw toIntegrationError(e);
      }
    },

    async credits() {
      try {
        return await client.credits();
      } catch (e) {
        throw toIntegrationError(e);
      }
    },
  };
  return provider;
}
