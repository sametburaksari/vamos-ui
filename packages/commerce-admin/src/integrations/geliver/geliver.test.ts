import { describe, expect, it, vi } from "vitest";
import type { ShipmentRequest } from "@vamos-ui/react/commerce";
import { IntegrationError } from "../shared/errors";
import { geliver, geliverEnv, parcelOf } from "./adapter";
import { GeliverClient } from "./client";
import { selectOffer } from "./offers";
import { provinceCode } from "./provinces";
import { GeliverSandbox, quoteSandboxOffers } from "./sandbox";
import { mapGeliverShipmentStatus } from "./status";

// Obviously fake token, never a real credential.
const TOKEN = "test-token-not-real-0123456789abcdef";
const NOW = new Date("2026-12-07T09:00:00Z");

function sandbox() {
  const api = new GeliverSandbox({ now: () => NOW });
  api.addSenderAddress({ name: "Örnek Atölye", email: "kargo@example.com", phone: "+905550000001", address1: "Deneme Cad. 1", countryCode: "TR", cityName: "Eskişehir", cityCode: "26", districtName: "Odunpazarı", zip: "26000" });
  return api;
}

const REQ: ShipmentRequest = {
  orderId: "VB-261207-AAAA",
  recipient: { name: "Deniz Örnek", phone: "+905550000000", address: "Deneme Sk. 3", district: "Merkez", city: "Bolu", zipCode: "14000" },
  parcels: [{ weight: 1200, desi: 3 }],
};

describe("geliver", () => {
  it("knows plate codes", () => {
    expect(provinceCode("İstanbul")).toBe("34");
    expect(provinceCode("ISTANBUL")).toBe("34");
    expect(provinceCode("izmir")).toBe("35");
    expect(provinceCode("Şanlıurfa")).toBe("63");
    expect(provinceCode("Düzce")).toBe("81");
    expect(provinceCode("6")).toBe("06");
    expect(provinceCode("Atlantis")).toBeNull();
  });

  it("turns grams and desi into one parcel", () => {
    expect(parcelOf(REQ, { length: 20, width: 15, height: 10, weight: 1 })).toEqual({ length: 21, width: 21, height: 21, weight: 1.2 });
    expect(parcelOf({ orderId: "x" }, { length: 20, width: 15, height: 10, weight: 1 })).toEqual({ length: 20, width: 15, height: 10, weight: 1 });
  });

  it("creates a shipment, buys the cheapest label and tracks it to delivery", async () => {
    const api = sandbox();
    const carrier = geliver({ api, fallbackEmail: "orders@example.com", now: () => NOW });
    const s = await carrier.createShipment(REQ);
    expect(s).toMatchObject({ status: "created", shipmentId: expect.stringMatching(/^shp_/), labelUrl: expect.stringContaining(".pdf") });
    const cheapest = selectOffer(quoteSandboxOffers({ length: 21, width: 21, height: 21, weight: 1.2, fromCity: "26", toCity: "14" }), { strategy: "cheapest" })!;
    expect(s.carrier).toBe(cheapest.providerCode!.toLowerCase());
    expect(api.created[0]).toMatchObject({ recipientAddress: { cityCode: "14", email: "orders@example.com" }, order: { orderNumber: "VB-261207-AAAA" } });
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) seen.push((await carrier.getStatus(s.trackingNumber)).status);
    expect(seen).toEqual(["picked_up", "in_transit", "out_for_delivery", "delivered", "delivered"]);
    expect(await carrier.cancel(s.trackingNumber)).toBe(false);
  });

  it("supports cash on delivery and preferred carriers", async () => {
    const api = sandbox();
    const carrier = geliver({ api, fallbackEmail: "orders@example.com", offer: { strategy: "preferred", preferredCarriers: ["ARAS"] } });
    const s = await carrier.createShipment({ ...REQ, codAmount: 1500_00 });
    expect(s.carrier).toBe("aras");
    expect(api.created[0]).toMatchObject({ productPaymentOnDelivery: true, order: { totalAmount: "1500.00" } });
  });

  it("cancels before pickup", async () => {
    const api = sandbox();
    const carrier = geliver({ api, fallbackEmail: "orders@example.com" });
    const s = await carrier.createShipment(REQ);
    expect(await carrier.cancel(s.trackingNumber)).toBe(true);
    expect((await carrier.getStatus(s.shipmentId!)).status).toBe("cancelled");
  });

  it("refuses incomplete recipients", async () => {
    const carrier = geliver({ api: sandbox() });
    await expect(carrier.createShipment(REQ)).rejects.toMatchObject({ code: "validation", message: expect.stringContaining("e-mail") });
    await expect(geliver({ api: sandbox(), fallbackEmail: "a@example.com" }).createShipment({ ...REQ, recipient: { ...REQ.recipient!, city: "Atlantis" } })).rejects.toThrow(/province/);
  });

  it("maps tracking codes", () => {
    expect(mapGeliverShipmentStatus({ statusCode: "CANCELLED" })).toBe("cancelled");
    expect(mapGeliverShipmentStatus({ trackingStatus: { trackingStatusCode: "FAILURE" } })).toBe("exception");
    expect(mapGeliverShipmentStatus({ trackingStatus: { trackingStatusCode: "TRANSIT", trackingSubStatusCode: "package_accepted" } })).toBe("picked_up");
    expect(mapGeliverShipmentStatus({})).toBe("created");
  });

  it("HTTP client: Bearer auth, string dimensions, test flag, envelope errors without the token", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const responses = [
      { status: 200, body: { result: true, data: { id: "shp_1" } } },
      { status: 200, body: { result: false, message: `bad token ${TOKEN}`, code: "E1" } },
    ];
    const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      const next = responses.shift()!;
      return new Response(JSON.stringify(next.body), { status: next.status, headers: { "content-type": "application/json" } });
    });
    const client = new GeliverClient({ apiKey: TOKEN, fetch, test: true, retry: { retries: 0 } });
    const shipment = await client.createShipment({ senderAddressID: "adr_1", recipientAddress: { name: "D", email: "d@example.com", phone: "+905550000000", address1: "x", countryCode: "TR", cityName: "Bolu", cityCode: "14", districtName: "Merkez" }, length: 10, width: 10, height: 10, weight: 1 });
    expect(shipment.id).toBe("shp_1");
    expect(calls[0]!.url).toBe("https://api.geliver.io/api/v1/shipments");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ length: "10", weight: "1", test: true, distanceUnit: "cm", massUnit: "kg" });
    const err = await client.getShipment("shp_1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IntegrationError);
    expect((err as Error).message).not.toContain(TOKEN);
    expect(() => new GeliverClient({ apiKey: " " })).toThrow(/GELIVER_API_KEY/);
    expect(geliverEnv({ GELIVER_API_KEY: "k", GELIVER_TEST: "1" })).toEqual({ apiKey: "k", test: true });
  });
});
