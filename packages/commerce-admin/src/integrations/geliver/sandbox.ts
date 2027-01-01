/**
 * Geliver demo sandbox: the same `GeliverApi` surface backed by memory (ported from vMarketing
 * geliver/sandbox.ts). Behaviour mirrors Geliver's test mode: offers are ready on create, and after
 * a label is bought every GET advances tracking one step. Tariffs are invented demo numbers.
 */
import { IntegrationError } from "../shared/errors";
import { GELIVER, type GeliverApi } from "./client";
import type { CreateShipmentInput, GeliverAddress, GeliverAddressInput, GeliverOffer, GeliverOfferList, GeliverShipment, GeliverTracking, GeliverTransaction } from "./types";

/** Volumetric weight (desi) Turkish carriers use: cm³ / 3000. */
export const desiOf = (p: { length: number; width: number; height: number }) => Math.round(((p.length * p.width * p.height) / 3000) * 100) / 100;
export const chargeableDesi = (p: { length: number; width: number; height: number; weight: number }) => Math.max(1, Math.ceil(Math.max(desiOf(p), p.weight)));

/** Demo tariffs (TRY, VAT included). Not real prices. */
const TARIFFS = [
  { code: "YURTICI", service: "YURTICI_STANDART", base: 89.9, perDesi: 9.5, hours: 36, rating: 4.4, cod: true },
  { code: "ARAS", service: "ARAS_STANDART", base: 84.5, perDesi: 9.9, hours: 40, rating: 4.2, cod: true },
  { code: "MNG", service: "MNG_STANDART", base: 82.0, perDesi: 10.4, hours: 44, rating: 4.1, cod: true },
  { code: "SURAT", service: "SURAT_STANDART", base: 74.9, perDesi: 10.9, hours: 48, rating: 3.9, cod: true },
  { code: "PTT", service: "PTT_STANDART", base: 69.9, perDesi: 8.9, hours: 72, rating: 3.7, cod: false },
  { code: "HEPSIJET", service: "HEPSIJET_STANDART", base: 79.0, perDesi: 9.2, hours: 30, rating: 4.5, cod: false },
];

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Deterministic demo offers for a parcel and route. */
export function quoteSandboxOffers(input: { length: number; width: number; height: number; weight: number; fromCity?: string; toCity?: string; cashOnDelivery?: boolean; codAmount?: number }, idPrefix = "ofr_demo"): GeliverOffer[] {
  const desi = chargeableDesi(input);
  const sameCity = !!input.fromCity && input.fromCity === input.toCity;
  const routeSeed = hash(`${input.fromCity ?? ""}>${input.toCity ?? ""}`);
  return TARIFFS.filter((t) => !input.cashOnDelivery || t.cod).map((t, index) => {
    const wobble = ((routeSeed >> (index * 3)) % 7) - 3;
    let price = t.base + t.perDesi * Math.max(0, desi - 1) + wobble;
    if (sameCity) price *= 0.85;
    if (input.cashOnDelivery) price += Math.max(15, (input.codAmount ?? 0) * 0.012);
    const hours = sameCity ? Math.max(12, t.hours - 18) : t.hours;
    const amount = price.toFixed(2);
    return { id: `${idPrefix}_${t.code.toLowerCase()}`, amount, amountLocal: amount, totalAmount: amount, totalAmountLocal: amount, currency: "TRY", currencyLocal: "TRY", providerCode: t.code, providerServiceCode: t.service, averageEstimatedTime: hours, minEstimatedTime: Math.max(12, hours - 12), maxEstimatedTime: hours + 12, rating: t.rating, test: true };
  });
}

function offerList(offers: GeliverOffer[]): GeliverOfferList {
  const cheapest = [...offers].sort((a, b) => Number(a.totalAmount) - Number(b.totalAmount))[0];
  const fastest = [...offers].sort((a, b) => (a.averageEstimatedTime ?? 0) - (b.averageEstimatedTime ?? 0))[0];
  return { list: offers, ...(cheapest ? { cheapest } : {}), ...(fastest ? { fastest } : {}), percentageCompleted: 100, totalOffersRequested: offers.length, totalOffersCompleted: offers.length };
}

const TRACK: GeliverTracking[] = [
  { trackingStatusCode: "PRE_TRANSIT", trackingSubStatusCode: "information_received", statusDetails: "Etiket oluşturuldu" },
  { trackingStatusCode: "TRANSIT", trackingSubStatusCode: "package_accepted", statusDetails: "Kargo şubeye teslim edildi" },
  { trackingStatusCode: "TRANSIT", trackingSubStatusCode: "package_departed", statusDetails: "Transfer merkezinden çıktı" },
  { trackingStatusCode: "TRANSIT", trackingSubStatusCode: "out_for_delivery", statusDetails: "Dağıtıma çıktı" },
  { trackingStatusCode: "DELIVERED", trackingSubStatusCode: "delivered", statusDetails: "Alıcıya teslim edildi" },
];

const notFound = (what: string) => new IntegrationError("not_found", `geliver: ${what} not found`, { provider: GELIVER, status: 404 });

export class GeliverSandbox implements GeliverApi {
  readonly mode = "sandbox" as const;
  readonly #now: () => Date;
  readonly addresses: GeliverAddress[] = [];
  readonly shipments = new Map<string, { shipment: GeliverShipment; step: number }>();
  /** Every createShipment input, for assertions. */
  readonly created: CreateShipmentInput[] = [];
  #seq = 0;

  constructor(options: { now?: () => Date } = {}) {
    this.#now = options.now ?? (() => new Date());
  }

  #id(prefix: string): string {
    this.#seq += 1;
    return `${prefix}_demo_${String(this.#seq).padStart(4, "0")}`;
  }

  #get(id: string) {
    const found = this.shipments.get(id);
    if (!found) throw notFound(`shipment ${id}`);
    return found;
  }

  /** Adds a sender address (the real one is created in Geliver's panel). */
  addSenderAddress(input: GeliverAddressInput): GeliverAddress {
    if (!input.phone || !input.zip) throw new IntegrationError("validation", "geliver: sender phone and zip are required", { provider: GELIVER });
    const address: GeliverAddress = { ...input, id: this.#id("adr"), isRecipientAddress: false };
    this.addresses.push(address);
    return address;
  }

  async listSenderAddresses(): Promise<GeliverAddress[]> {
    return [...this.addresses];
  }

  async createShipment(input: CreateShipmentInput): Promise<GeliverShipment> {
    if (!this.addresses.some((a) => a.id === input.senderAddressID)) throw new IntegrationError("validation", "geliver: unknown senderAddressID", { provider: GELIVER });
    if ("recipientAddress" in input && (!input.recipientAddress.phone || !input.recipientAddress.email)) throw new IntegrationError("validation", "geliver: recipient phone and email are required", { provider: GELIVER });
    this.created.push(input);
    const id = this.#id("shp");
    const toCity = "recipientAddress" in input ? input.recipientAddress.cityCode : undefined;
    const fromCity = this.addresses.find((a) => a.id === input.senderAddressID)?.cityCode;
    const offers = quoteSandboxOffers(
      { length: Number(input.length), width: Number(input.width), height: Number(input.height), weight: Number(input.weight), ...(fromCity ? { fromCity } : {}), ...(toCity ? { toCity } : {}), cashOnDelivery: input.productPaymentOnDelivery === true, ...(input.order?.totalAmount ? { codAmount: Number(input.order.totalAmount) } : {}) },
      `ofr_${id}`,
    ).filter((o) => !input.providerServiceCode || o.providerServiceCode === input.providerServiceCode);
    const at = this.#now().toISOString();
    const shipment: GeliverShipment = { id, statusCode: "SHIPMENT_CREATED", test: true, offers: offerList(offers), productPaymentOnDelivery: input.productPaymentOnDelivery === true, createdAt: at, updatedAt: at };
    this.shipments.set(id, { shipment, step: -1 });
    return shipment;
  }

  async getShipment(id: string): Promise<GeliverShipment> {
    const entry = this.#get(id);
    if (entry.step >= 0 && entry.step < TRACK.length - 1 && !entry.shipment.statusCode?.includes("CANCEL")) {
      entry.step += 1;
      entry.shipment = { ...entry.shipment, trackingStatus: { ...TRACK[entry.step], statusDate: this.#now().toISOString() }, updatedAt: this.#now().toISOString() };
    }
    return entry.shipment;
  }

  async waitForOffers(id: string): Promise<GeliverOfferList> {
    return this.#get(id).shipment.offers ?? offerList([]);
  }

  async acceptOffer(offerId: string): Promise<GeliverTransaction> {
    for (const entry of this.shipments.values()) {
      const offer = entry.shipment.offers?.list?.find((o) => o.id === offerId);
      if (!offer) continue;
      if (entry.shipment.acceptedOfferID) throw new IntegrationError("conflict", "geliver: an offer was already accepted", { provider: GELIVER, status: 409 });
      const tracking = `GLV${String(hash(offerId) % 1e10).padStart(10, "0")}`;
      entry.step = 0;
      entry.shipment = {
        ...entry.shipment,
        statusCode: "LABEL_PURCHASED",
        acceptedOfferID: offerId,
        ...(offer.providerCode ? { providerCode: offer.providerCode } : {}),
        ...(offer.providerServiceCode ? { providerServiceCode: offer.providerServiceCode } : {}),
        ...(offer.totalAmount ? { totalAmount: offer.totalAmount } : {}),
        barcode: tracking,
        trackingNumber: tracking,
        trackingStatus: { ...TRACK[0], statusDate: this.#now().toISOString() },
        labelURL: `https://sandbox.geliver.invalid/labels/${entry.shipment.id}.pdf`,
        labelFileType: "PDF",
        responsiveLabelURL: `https://sandbox.geliver.invalid/labels/${entry.shipment.id}.html`,
      };
      return { id: this.#id("trx"), isPayed: true, offerID: offerId, shipmentID: entry.shipment.id, shipment: entry.shipment };
    }
    throw notFound("offer");
  }

  async cancelShipment(id: string): Promise<GeliverShipment> {
    const entry = this.#get(id);
    if (entry.step >= 1) throw new IntegrationError("conflict", "geliver: shipment already handed to the carrier", { provider: GELIVER, status: 409 });
    entry.shipment = { ...entry.shipment, statusCode: "CANCELLED", updatedAt: this.#now().toISOString() };
    return entry.shipment;
  }
}
