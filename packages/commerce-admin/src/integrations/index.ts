/**
 * @vamos-ui/commerce-admin/integrations — provider integrations for the store core of
 * `@vamos-ui/react/commerce`: QNB e-Arşiv invoices, Trendyol and Hepsiburada marketplaces, and the
 * Geliver shipping aggregator. Server code, React-free, Web-standard (fetch, WebCrypto, atob/btoa):
 * runs on Node 22+, Workers, Deno, Bun. Every network call goes through an injectable `fetch`;
 * each provider ships an in-process fake/sandbox for tests and demos.
 *
 * Credentials come from options (read them from env vars on the server, never from the browser):
 *
 *   QNB e-Arşiv   QNB_EARSIV_ENV (test | production), QNB_EARSIV_USERNAME, QNB_EARSIV_PASSWORD,
 *                 QNB_EARSIV_VKN, QNB_EARSIV_SERIES (3 chars, defined in the QNB portal), QNB_EARSIV_ERP_CODE
 *   Trendyol      TRENDYOL_SELLER_ID, TRENDYOL_API_KEY, TRENDYOL_API_SECRET, TRENDYOL_API_BASE (optional)
 *   Hepsiburada   HEPSIBURADA_MERCHANT_ID, HEPSIBURADA_USERNAME, HEPSIBURADA_PASSWORD, HEPSIBURADA_MODE (test = SIT hosts)
 *   Geliver       GELIVER_API_KEY, GELIVER_TEST (1 = test shipments), GELIVER_SENDER_ADDRESS_ID
 *
 * Setup:
 *
 * ```ts
 * import { memoryStore } from "@vamos-ui/react/data";            // or sqlite/d1/postgres/upstash
 * import { createOrderRepo, createInventory } from "@vamos-ui/react/commerce/server";
 * import { qnbEarsiv, qnbEarsivEnv, trendyol, trendyolEnv, hepsiburada, hepsiburadaEnv, geliver, geliverEnv, syncMarketplaceOrders } from "@vamos-ui/commerce-admin/integrations";
 *
 * const store = memoryStore();
 * const orders = createOrderRepo(store);
 * const inventory = createInventory(store);
 *
 * // e-Arşiv: one invoice per order (idempotent), QNB e-mails it to the buyer.
 * const invoices = qnbEarsiv({
 *   ...qnbEarsivEnv(process.env),
 *   seller: { name: "Örnek Ltd. Şti.", taxOffice: "Merkez", address: { street: "…", district: "…", city: "…" } },
 *   store,
 * });
 * const issued = await invoices.issue({ order: (await orders.get(orderId))! });
 *
 * // Marketplaces: pull orders (cron, every few minutes), push stock and prices.
 * const ty = trendyol({ ...trendyolEnv(process.env), store });
 * const report = await syncMarketplaceOrders({ adapter: ty, orders, inventory, since: lastRun });
 * await ty.pushStock([{ sku: "MUG-SAND", quantity: await inventory.available("MUG-SAND") }]);
 * const hb = hepsiburada({ ...hepsiburadaEnv(process.env), store });
 *
 * // Shipping labels through Geliver (cheapest offer by default).
 * const carrier = geliver({ ...geliverEnv(process.env), fallbackEmail: "orders@shop.example", store });
 * const shipment = await carrier.createShipment({ orderId, recipient, parcels: [{ weight: 1200 }] });
 * await orders.setTracking(orderId, { carrier: shipment.carrier, number: shipment.trackingNumber, url: shipment.trackingUrl });
 * ```
 *
 * Not verified against the live services (no live calls were made while porting): QNB production
 * endpoints, Trendyol/Hepsiburada production behaviour beyond what the vMarketing sources
 * documented, Geliver tracking status codes. Errors are `IntegrationError` (stable `code`, never
 * containing credentials).
 */

export { IntegrationError, isIntegrationError, type IntegrationErrorCode } from "./shared/errors";
export { retryingFetch, type FetchLike, type RetryOptions, type Sleep } from "./shared/http";
export { fromMajor, toMajor, quoteFromLines, type ImportedLine } from "./shared/money";
export {
  syncMarketplaceOrders,
  autoMap,
  mappingStore,
  statusPath,
  buyerFrom,
  carrierIdFromName,
  MARKETPLACE_MAPPINGS,
  type SyncOptions,
  type SyncReport,
  type MappingStore,
  type MarketplaceListing,
  type AutoMapResult,
  type ImportedMarketplaceOrder,
} from "./shared/marketplace";

// QNB e-Arşiv
export { qnbEarsiv, qnbEarsivEnv, QNB_EARSIV_COLLECTION, type QnbEarsivOptions, type QnbEarsivProvider, type QnbSeller } from "./qnb/provider";
export { QnbClient, QnbError, QNB_ENDPOINTS, type QnbClientOptions, type QnbEnvironment, type QnbEndpoints } from "./qnb/client";
export { earsivUbl, ublTotals, unitCode, amountInWords, UblValidationError, type UblInput, type UblLine, type UblParty, type UblAddress, type UblTotals, type UblCurrency } from "./qnb/ubl";
export { linesFromQuote, buyerParty, buyerProblems, ANONYMOUS_TCKN } from "./qnb/order";
export { createQnbFake, type QnbFake, type QnbFakeFault, type QnbFakeInvoice } from "./qnb/fake";

// Trendyol
export { trendyol, trendyolEnv, TRENDYOL_API_BASE, TRENDYOL_STAGE_API_BASE, type TrendyolOptions, type TrendyolAdapter } from "./trendyol/adapter";
export { mapOrder as mapTrendyolPackage } from "./trendyol/mapping";
export { createTrendyolSandbox, type TrendyolSandbox } from "./trendyol/sandbox";

// Hepsiburada
export { hepsiburada, hepsiburadaEnv, HEPSIBURADA_BASE_URLS, type HepsiburadaOptions, type HepsiburadaAdapter, type HepsiburadaEnvironment } from "./hepsiburada/adapter";
export { createHepsiburadaSandbox, type HepsiburadaSandbox } from "./hepsiburada/sandbox";

// Geliver
export { geliver, geliverEnv, parcelOf, type GeliverOptions, type GeliverAdapter, type GeliverParcel } from "./geliver/adapter";
export { GeliverClient, GELIVER_BASE_URL, type GeliverApi, type GeliverClientOptions } from "./geliver/client";
export { GeliverSandbox, quoteSandboxOffers } from "./geliver/sandbox";
export { selectOffer, type OfferSelection, type OfferStrategy } from "./geliver/offers";
export { provinceCode } from "./geliver/provinces";
