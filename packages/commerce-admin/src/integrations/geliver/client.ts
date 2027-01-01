/**
 * Small typed Geliver client, ported from vMarketing geliver/client.ts (its governed fetch is
 * replaced by `retryingFetch`; webhooks and price lists are left out). Unwraps the
 * `{ result, data, message, code }` envelope; the token goes as `Authorization: Bearer` and never
 * into errors.
 *
 * Endpoints (confirmed by the source against the official SDK @geliver/sdk 1.3.0):
 *   GET    /addresses                 sender addresses
 *   POST   /shipments                 create shipment (`test: true` = test mode)
 *   GET    /shipments/{id}            shipment with offers, label URLs, trackingStatus
 *   DELETE /shipments/{id}            cancel
 *   POST   /transactions { offerID }  accept an offer = buy the label
 */
import { IntegrationError, codeForStatus, redact } from "../shared/errors";
import { defaultSleep, retryingFetch, type FetchLike, type RetryOptions, type Sleep } from "../shared/http";
import { offersComplete } from "./offers";
import type { CreateShipmentInput, GeliverAddress, GeliverEnvelope, GeliverOfferList, GeliverShipment, GeliverTransaction } from "./types";

export const GELIVER = "geliver";
export const GELIVER_BASE_URL = "https://api.geliver.io/api/v1";

/** What the adapter needs; implemented by the HTTP client and by `GeliverSandbox`. */
export interface GeliverApi {
  readonly mode: "live" | "test" | "sandbox";
  listSenderAddresses(): Promise<GeliverAddress[]>;
  createShipment(input: CreateShipmentInput): Promise<GeliverShipment>;
  getShipment(id: string): Promise<GeliverShipment>;
  /** Polls until offers reach 100 % (or a cheapest offer exists). */
  waitForOffers(id: string, options?: { intervalMs?: number; timeoutMs?: number }): Promise<GeliverOfferList>;
  acceptOffer(offerId: string): Promise<GeliverTransaction>;
  cancelShipment(id: string): Promise<GeliverShipment>;
}

export interface GeliverClientOptions {
  apiKey: string;
  fetch?: FetchLike;
  baseUrl?: string;
  /** Test mode: shipments are created with `test: true` (no charge). */
  test?: boolean;
  retry?: RetryOptions;
  sleep?: Sleep;
  now?: () => number;
}

export class GeliverClient implements GeliverApi {
  readonly mode: "live" | "test";
  readonly #apiKey: string;
  readonly #base: string;
  readonly #fetch: FetchLike;
  readonly #sleep: Sleep;
  readonly #now: () => number;

  constructor(o: GeliverClientOptions) {
    const apiKey = (o.apiKey ?? "").trim();
    if (!apiKey) throw new IntegrationError("config", "geliver: API token is missing (GELIVER_API_KEY)", { provider: GELIVER });
    this.#apiKey = apiKey;
    this.mode = o.test ? "test" : "live";
    this.#base = (o.baseUrl ?? GELIVER_BASE_URL).replace(/\/+$/, "");
    this.#sleep = o.sleep ?? defaultSleep;
    this.#now = o.now ?? (() => Date.now());
    this.#fetch = retryingFetch(o.fetch ?? ((i, init) => globalThis.fetch(i, init)), { sleep: this.#sleep, ...o.retry });
  }

  async #request<T>(method: "GET" | "POST" | "DELETE", path: string, opts: { query?: Record<string, string | number | boolean | undefined>; body?: unknown } = {}, unwrap: "data" | "envelope" = "data"): Promise<T> {
    const url = new URL(this.#base + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.append(k, String(v));
    const headers: Record<string, string> = { Authorization: `Bearer ${this.#apiKey}`, Accept: "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    const response = await this.#fetch(url.toString(), { method, headers, ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}) });
    const text = await response.text();
    let json: GeliverEnvelope<T> | undefined;
    try {
      json = text ? (JSON.parse(text) as GeliverEnvelope<T>) : undefined;
    } catch {
      json = undefined;
    }
    const message = (fallback: string) => redact([json?.message, json?.additionalMessage].filter(Boolean).join(": ") || fallback, [this.#apiKey]);
    if (!response.ok) throw new IntegrationError(codeForStatus(response.status), `geliver: ${message(`HTTP ${response.status}`)}`, { provider: GELIVER, status: response.status, ...(json?.code ? { providerCode: json.code } : {}) });
    if (json && json.result === false) throw new IntegrationError("validation", `geliver: ${message("request rejected")}`, { provider: GELIVER, status: response.status, ...(json.code ? { providerCode: json.code } : {}) });
    if (unwrap === "envelope") return json as T;
    return (json?.data ?? json) as T;
  }

  async listSenderAddresses(): Promise<GeliverAddress[]> {
    // The role filter's query name is unverified in the source; filtered client-side as well.
    const page = await this.#request<GeliverEnvelope<GeliverAddress[]>>("GET", "/addresses", { query: { isRecipientAddress: false, limit: 100 } }, "envelope");
    return (page?.data ?? []).filter((a) => a.isRecipientAddress !== true);
  }

  createShipment(input: CreateShipmentInput): Promise<GeliverShipment> {
    if ("recipientAddress" in input && !input.recipientAddress.phone) throw new IntegrationError("validation", "geliver: recipient phone is required", { provider: GELIVER });
    const body: Record<string, unknown> = { ...input, length: String(input.length), width: String(input.width), height: String(input.height), weight: String(input.weight), distanceUnit: input.distanceUnit ?? "cm", massUnit: input.massUnit ?? "kg" };
    if (input.order) body.order = { sourceCode: "API", ...input.order };
    if (this.mode === "test") body.test = true;
    return this.#request("POST", "/shipments", { body });
  }

  getShipment(id: string): Promise<GeliverShipment> {
    return this.#request("GET", `/shipments/${encodeURIComponent(id)}`);
  }

  async waitForOffers(id: string, options: { intervalMs?: number; timeoutMs?: number } = {}): Promise<GeliverOfferList> {
    const interval = options.intervalMs ?? 1000;
    const timeout = options.timeoutMs ?? 60_000;
    const started = this.#now();
    for (;;) {
      const shipment = await this.getShipment(id);
      if (shipment.offers && (offersComplete(shipment.offers) || shipment.offers.cheapest)) return shipment.offers;
      if (this.#now() - started >= timeout) throw new IntegrationError("timeout", "geliver: offers were not ready in time", { provider: GELIVER });
      await this.#sleep(interval);
    }
  }

  acceptOffer(offerId: string): Promise<GeliverTransaction> {
    return this.#request("POST", "/transactions", { body: { offerID: offerId } });
  }

  cancelShipment(id: string): Promise<GeliverShipment> {
    return this.#request("DELETE", `/shipments/${encodeURIComponent(id)}`);
  }
}
