/**
 * Shipping carriers: a registry with public tracking-page links, and the `CarrierAdapter` interface
 * that carrier API integrations implement (create a shipment, read its status, cancel it). Only
 * the merchant-typed `manualCarrier` ships here; API adapters come later. React-free.
 *
 * ```ts
 * trackingUrl("yurtici", "123456789012");
 * // → "https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code=123456789012"
 * registerCarrier({ id: "local-courier", name: "Local courier", trackingUrl: "https://courier.example/t/{code}" });
 * const carrier = manualCarrier("aras");
 * const shipment = await carrier.createShipment({ orderId, trackingNumber: "1234567890" });
 * ```
 *
 * Tracking templates were checked on 2026-12-07 by opening each with a dummy number:
 *   verified  yurtici, aras, mng (DHL eCommerce Türkiye, ex-MNG Kargo; its page asks for a
 *             "Doğrula" click), hepsijet (number in the path), kolaygelsin (`q`, not `code`),
 *             ups, dhl (Express).
 *   NOT verified  ptt: the old gonderitakip.ptt.gov.tr link now redirects to the home page and no
 *             link format reads the number; the template is the home page.
 *             surat: the page loads but did not read `kargotakipno` and asks for a captcha.
 * Carriers change these pages; override with `registerCarrier` when one breaks.
 */

export interface CarrierInfo {
  id: string;
  name: string;
  /** Tracking page with `{code}` where the URL-encoded tracking number goes. No `{code}` = a page where the buyer types it. */
  trackingUrl: string;
  /** False when the template could not be confirmed (see the module comment). */
  verified?: boolean;
  website?: string;
}

const BUILT_IN: CarrierInfo[] = [
  { id: "yurtici", name: "Yurtiçi Kargo", trackingUrl: "https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code={code}", verified: true, website: "https://www.yurticikargo.com" },
  { id: "aras", name: "Aras Kargo", trackingUrl: "https://kargotakip.araskargo.com.tr/mainpage.aspx?code={code}", verified: true, website: "https://www.araskargo.com.tr" },
  { id: "mng", name: "DHL eCommerce (MNG Kargo)", trackingUrl: "https://kargotakip.dhlecommerce.com.tr/?takipNo={code}", verified: true, website: "https://www.dhlecommerce.com.tr" },
  { id: "ptt", name: "PTT Kargo", trackingUrl: "https://www.ptt.gov.tr/", verified: false, website: "https://www.ptt.gov.tr" },
  { id: "surat", name: "Sürat Kargo", trackingUrl: "https://www.suratkargo.com.tr/KargoTakip/?kargotakipno={code}", verified: false, website: "https://www.suratkargo.com.tr" },
  { id: "hepsijet", name: "HepsiJet", trackingUrl: "https://www.hepsijet.com/gonderi-takibi/{code}", verified: true, website: "https://www.hepsijet.com" },
  { id: "kolaygelsin", name: "Kolay Gelsin", trackingUrl: "https://kolaygelsin.com/tracking?q={code}", verified: true, website: "https://kolaygelsin.com" },
  { id: "ups", name: "UPS", trackingUrl: "https://www.ups.com/track?loc=tr_TR&tracknum={code}", verified: true, website: "https://www.ups.com" },
  { id: "dhl", name: "DHL Express", trackingUrl: "https://www.dhl.com/tr-en/home/tracking.html?tracking-id={code}&submit=1", verified: true, website: "https://www.dhl.com" },
];

const registry = new Map<string, CarrierInfo>(BUILT_IN.map((c) => [c.id, c]));

/** Every carrier, built-in and registered. */
export const listCarriers = (): CarrierInfo[] => [...registry.values()];

export const getCarrier = (id: string): CarrierInfo | undefined => registry.get(id);

/** Adds or replaces a carrier (a local courier, a fixed template). Process-wide. */
export function registerCarrier(info: CarrierInfo): void {
  if (!info?.id || !info.name || !/^https:\/\//.test(info.trackingUrl ?? "")) throw new TypeError("carriers: id, name and an https trackingUrl are required");
  registry.set(info.id, { ...info });
}

/** The tracking page for a number, or null for an unknown carrier or an empty number. */
export function trackingUrl(carrierId: string, code: string): string | null {
  const c = registry.get(carrierId);
  const n = String(code ?? "").trim();
  if (!c || !n) return null;
  return c.trackingUrl.includes("{code}") ? c.trackingUrl.replace("{code}", encodeURIComponent(n)) : c.trackingUrl;
}

export type ShipmentStatus = "created" | "picked_up" | "in_transit" | "out_for_delivery" | "delivered" | "returned" | "cancelled" | "exception" | "unknown";

export interface ShipmentRequest {
  orderId: string;
  /** Manual carriers: the number from the merchant's carrier receipt. API carriers ignore it. */
  trackingNumber?: string;
  recipient?: { name: string; email?: string; phone?: string; address: string; district?: string; city: string; zipCode?: string; country?: string };
  /** Weight in kg, desi, and optional dimensions in cm. */
  parcels?: { weight?: number; desi?: number; length?: number; width?: number; height?: number }[];
  /** Carrier-side sender / warehouse reference when the merchant has several. */
  senderId?: string;
  /** Cash on delivery amount, minor units. */
  codAmount?: number;
  reference?: string;
}

export interface Shipment {
  carrier: string;
  trackingNumber: string;
  trackingUrl?: string;
  /** Carrier-side id when different from the tracking number. */
  shipmentId?: string;
  /** Label PDF/ZPL link from API carriers. */
  labelUrl?: string;
  status: ShipmentStatus;
  createdAt: string;
}

export interface ShipmentStatusResult {
  status: ShipmentStatus;
  /** Carrier's own wording of the last event. */
  detail?: string;
  at?: string;
  events?: { at: string; status: ShipmentStatus; detail?: string; location?: string }[];
}

/** What a carrier integration implements (Yurtiçi, Aras, DHL eCommerce … APIs come later). */
export interface CarrierAdapter {
  readonly id: string;
  readonly name: string;
  createShipment(req: ShipmentRequest): Promise<Shipment>;
  /** `unknown` when the carrier cannot be asked (manual carriers). */
  /** `shipment` (as `createShipment` returned it) is passed when known, for carriers that work by their own id. */
  getStatus(trackingNumber: string, shipment?: Shipment): Promise<ShipmentStatusResult>;
  /** True when the carrier cancelled it (or nothing needed cancelling). */
  cancel(trackingNumber: string, shipment?: Shipment): Promise<boolean>;
}

/**
 * The merchant ships at the counter and types the tracking number: no API calls. `getStatus` is
 * `unknown` (the buyer follows the tracking link) and `cancel` always succeeds.
 */
export function manualCarrier(carrierId: string, opts: { now?: () => Date } = {}): CarrierAdapter {
  const info = registry.get(carrierId) ?? { id: carrierId, name: carrierId, trackingUrl: "" };
  const now = opts.now ?? (() => new Date());
  return {
    id: info.id,
    name: info.name,
    async createShipment(req) {
      const number = String(req.trackingNumber ?? "").trim();
      if (!number) throw new TypeError("carriers: a manual shipment needs the tracking number");
      const url = trackingUrl(info.id, number);
      return { carrier: info.id, trackingNumber: number, ...(url ? { trackingUrl: url } : {}), status: "created", createdAt: now().toISOString() };
    },
    async getStatus() {
      return { status: "unknown" };
    },
    async cancel() {
      return true;
    },
  };
}
