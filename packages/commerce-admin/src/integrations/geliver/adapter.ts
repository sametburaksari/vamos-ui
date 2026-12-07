/**
 * `geliver(options)`: the store's `CarrierAdapter` over Geliver (geliver.io), a Turkish shipping
 * aggregator that sells labels of Yurtiçi, Aras, DHL eCommerce (MNG), Sürat, PTT, HepsiJet … .
 * Ported from vMarketing's Geliver client/sandbox; the flow is the one its automation used:
 *
 *   createShipment: POST /shipments (sender address id from the Geliver panel, recipient address,
 *   parcel) → wait for offers → pick one (cheapest by default, or fastest / preferred carriers)
 *   → POST /transactions (buys the label) → tracking number, carrier and label URL.
 *   getStatus: GET /shipments/{id}, tracking status mapped to the store's statuses.
 *   cancel: DELETE /shipments/{id}; false when the carrier already has the parcel.
 *
 * Geliver works by shipment id while `CarrierAdapter` passes tracking numbers: the adapter keeps a
 * tracking number → shipment id index in `store` (collection `geliver_shipments`) and also accepts
 * a shipment id directly (`Shipment.shipmentId`).
 */
import { memoryStore, type DataStore } from "@vamos-ui/react/data";
import { trackingUrl, type CarrierAdapter, type Shipment, type ShipmentRequest, type ShipmentStatusResult } from "@vamos-ui/react/commerce";
import { IntegrationError } from "../shared/errors";
import type { FetchLike, RetryOptions, Sleep } from "../shared/http";
import { toMajor } from "../shared/money";
import { GELIVER, GeliverClient, type GeliverApi } from "./client";
import { selectOffer, type OfferSelection } from "./offers";
import { provinceCode } from "./provinces";
import { mapGeliverShipmentStatus, mapTrackingStatus } from "./status";
import type { GeliverShipment } from "./types";

export const GELIVER_SHIPMENTS = "geliver_shipments";

/** Geliver provider codes → carrier registry ids of @vamos-ui/react/commerce. */
const CARRIER_IDS: Record<string, string> = { YURTICI: "yurtici", ARAS: "aras", MNG: "mng", SURAT: "surat", PTT: "ptt", HEPSIJET: "hepsijet", KOLAYGELSIN: "kolaygelsin" };

export const carrierIdOfProvider = (code: string | undefined) => {
  const upper = (code ?? "").toUpperCase();
  const key = Object.keys(CARRIER_IDS).find((k) => upper === k || upper.startsWith(`${k}_`));
  return key ? CARRIER_IDS[key]! : upper.toLowerCase() || GELIVER;
};

export interface GeliverParcel {
  /** cm */
  length: number;
  width: number;
  height: number;
  /** kg */
  weight: number;
}

export interface GeliverOptions {
  /** API token from app.geliver.io › API tokens. Env: GELIVER_API_KEY. Not needed with `api`. */
  apiKey?: string;
  /** Test mode (`test: true` shipments, no charge). Env: GELIVER_TEST=1. */
  test?: boolean;
  /** Sender address id (create the address in the Geliver panel). Env: GELIVER_SENDER_ADDRESS_ID. Default: the first sender address. */
  senderAddressId?: string;
  /** How an offer is picked. Default cheapest. */
  offer?: OfferSelection;
  /** Parcel when the request has none. Default 20×15×10 cm, 1 kg. */
  defaultParcel?: GeliverParcel;
  /** Recipient e-mail when the request has none (Geliver requires one), e.g. the shop's own address. */
  fallbackEmail?: string;
  /** Store URL Geliver shows with the order. */
  sourceIdentifier?: string;
  /** Keeps tracking number → shipment id (collection `geliver_shipments`). Default: memory. */
  store?: DataStore;
  /** A ready API (tests, demos: `new GeliverSandbox()`); otherwise the HTTP client is built from apiKey. */
  api?: GeliverApi;
  baseUrl?: string;
  fetch?: FetchLike;
  retry?: RetryOptions;
  sleep?: Sleep;
  /** Offer polling. Default 1 s interval, 60 s timeout. */
  offerWait?: { intervalMs?: number; timeoutMs?: number };
  now?: () => Date;
}

export function geliverEnv(env: Record<string, string | undefined>): Pick<GeliverOptions, "apiKey" | "test" | "senderAddressId"> {
  return { apiKey: env.GELIVER_API_KEY ?? "", test: /^(1|true|yes)$/i.test(env.GELIVER_TEST ?? ""), ...(env.GELIVER_SENDER_ADDRESS_ID ? { senderAddressId: env.GELIVER_SENDER_ADDRESS_ID } : {}) };
}

export type GeliverAdapter = CarrierAdapter & {
  readonly api: GeliverApi;
  /** The raw shipment (offers, label URLs, tracking) by tracking number or shipment id. */
  getShipment(trackingOrId: string): Promise<GeliverShipment>;
};

/** One parcel for Geliver from the request's parcels: weights add up (grams → kg), desi becomes a cube. */
export function parcelOf(req: ShipmentRequest, fallback: GeliverParcel): GeliverParcel {
  const parcels = req.parcels ?? [];
  if (!parcels.length) return fallback;
  const grams = parcels.reduce((s, p) => s + (p.weight ?? 0), 0);
  const desi = parcels.reduce((s, p) => s + (p.desi ?? 0), 0);
  const weight = grams > 0 ? Math.max(0.1, Math.round(grams / 100) / 10) : fallback.weight;
  if (!(desi > 0)) return { ...fallback, weight };
  const side = Math.max(1, Math.round(Math.cbrt(desi * 3000)));
  return { length: side, width: side, height: side, weight };
}

export function geliver(o: GeliverOptions = {}): GeliverAdapter {
  const api: GeliverApi =
    o.api ??
    new GeliverClient({
      apiKey: o.apiKey ?? "",
      ...(o.test ? { test: true } : {}),
      ...(o.baseUrl ? { baseUrl: o.baseUrl } : {}),
      ...(o.fetch ? { fetch: o.fetch } : {}),
      ...(o.retry ? { retry: o.retry } : {}),
      ...(o.sleep ? { sleep: o.sleep } : {}),
    });
  const store = o.store ?? memoryStore();
  const now = o.now ?? (() => new Date());
  const fallbackParcel = o.defaultParcel ?? { length: 20, width: 15, height: 10, weight: 1 };
  let sender = o.senderAddressId;

  async function senderId(): Promise<string> {
    if (sender) return sender;
    const first = (await api.listSenderAddresses())[0];
    if (!first) throw new IntegrationError("config", "geliver: no sender address; create one in the Geliver panel or set GELIVER_SENDER_ADDRESS_ID", { provider: GELIVER });
    sender = first.id;
    return sender;
  }

  async function shipmentIdOf(trackingOrId: string): Promise<string> {
    return (await store.get<string>(GELIVER_SHIPMENTS, trackingOrId))?.value ?? trackingOrId;
  }

  function toShipment(s: GeliverShipment, fallbackNumber: string): Shipment {
    const carrier = carrierIdOfProvider(s.providerCode ?? s.providerServiceCode);
    const number = s.trackingNumber ?? s.barcode ?? fallbackNumber;
    const url = s.trackingUrl ?? trackingUrl(carrier, number) ?? undefined;
    return {
      carrier,
      trackingNumber: number,
      ...(url ? { trackingUrl: url } : {}),
      shipmentId: s.id,
      ...(s.labelURL || s.responsiveLabelURL ? { labelUrl: s.labelURL ?? s.responsiveLabelURL } : {}),
      status: mapGeliverShipmentStatus(s),
      createdAt: s.createdAt ?? now().toISOString(),
    };
  }

  return {
    id: GELIVER,
    name: "Geliver",
    api,

    async createShipment(req) {
      const r = req.recipient;
      const email = (r as { email?: string } | undefined)?.email ?? o.fallbackEmail;
      const missing = [!r?.name && "name", !r?.phone && "phone", !r?.address && "address", !r?.city && "city", !r?.district && "district", !email && "e-mail (pass fallbackEmail)"].filter(Boolean);
      if (missing.length) throw new IntegrationError("validation", `geliver: recipient ${missing.join(", ")} required`, { provider: GELIVER });
      const cityCode = provinceCode(r!.city);
      if (!cityCode) throw new IntegrationError("validation", `geliver: unknown province "${r!.city}"`, { provider: GELIVER });
      const parcel = parcelOf(req, fallbackParcel);
      const cod = (req.codAmount ?? 0) > 0;
      const created = await api.createShipment({
        senderAddressID: await senderId(),
        recipientAddress: { name: r!.name, email: email!, phone: r!.phone!, address1: r!.address, countryCode: "TR", cityName: r!.city, cityCode, districtName: r!.district!, ...(r!.zipCode ? { zip: r!.zipCode } : {}) },
        ...parcel,
        ...(cod ? { productPaymentOnDelivery: true } : {}),
        order: { orderNumber: req.reference ?? req.orderId, ...(o.sourceIdentifier ? { sourceIdentifier: o.sourceIdentifier } : {}), ...(cod ? { totalAmount: toMajor(req.codAmount!).toFixed(2), totalAmountCurrency: "TRY" } : {}) },
      });
      const offers = await api.waitForOffers(created.id, o.offerWait);
      const offer = selectOffer(offers, o.offer ?? { strategy: "cheapest" });
      if (!offer) throw new IntegrationError("validation", "geliver: no carrier offered this shipment (check the offer selection)", { provider: GELIVER });
      const trx = await api.acceptOffer(offer.id);
      const shipment = trx.shipment?.trackingNumber ? trx.shipment : await api.getShipment(created.id);
      const out = toShipment(shipment, created.id);
      if (out.trackingNumber !== created.id) await store.put(GELIVER_SHIPMENTS, out.trackingNumber, created.id);
      return out;
    },

    async getShipment(trackingOrId) {
      return api.getShipment(await shipmentIdOf(trackingOrId));
    },

    async getStatus(trackingNumber): Promise<ShipmentStatusResult> {
      const s = await api.getShipment(await shipmentIdOf(trackingNumber));
      const t = s.trackingStatus;
      const status = mapGeliverShipmentStatus(s);
      const at = t?.statusDate ?? s.updatedAt;
      return {
        status,
        ...(t?.statusDetails ? { detail: t.statusDetails } : {}),
        ...(at ? { at } : {}),
        ...(t && at ? { events: [{ at, status: mapTrackingStatus(t) ?? status, ...(t.statusDetails ? { detail: t.statusDetails } : {}), ...(t.locationName ? { location: t.locationName } : {}) }] } : {}),
      };
    },

    async cancel(trackingNumber) {
      try {
        const s = await api.cancelShipment(await shipmentIdOf(trackingNumber));
        return mapGeliverShipmentStatus(s) === "cancelled";
      } catch (e) {
        if (e instanceof IntegrationError && e.code === "conflict") return false;
        throw e;
      }
    },
  };
}
