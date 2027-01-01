// Public API of @vamos-ui/react/commerce/server — the store core over a DataStore
// (@vamos-ui/react/data): products, inventory, orders, returns and refunds, buyer status emails,
// and the contracts for carriers, invoices and marketplaces. React-free, Web-standard APIs only.
// Server code: it is a separate entry so browser bundles that import `@vamos-ui/react/commerce`
// (pricing, the cart) never pull it in.
//
//   import { createProductRepo, createInventory, createOrderRepo, createReturnRepo, catalogFromStore } from "@vamos-ui/react/commerce/server";
//   import { memoryStore } from "@vamos-ui/react/data";
//   const store = memoryStore();
//   const inventory = createInventory(store);
//   const orders = createOrderRepo(store);
//   const checkout = createCheckout({ catalog: await catalogFromStore(store, { currency: "TRY", inventory }), iyzico, orderSecret, inventory, orders });
export {
  createProductRepo,
  catalogFromStore,
  slugify,
  variantName,
  ProductError,
  PRODUCTS,
  PRODUCT_SLUGS,
  PRODUCT_SKUS,
  type Product,
  type ProductVariant,
  type ProductSeo,
  type ProductStatus,
  type ProductInput,
  type ProductPatch,
  type ProductRepo,
  type CatalogFromStoreOptions,
} from "./products";
export {
  createInventory,
  availableOf,
  mergeStockLines,
  STOCK,
  RESERVATIONS,
  MOVES,
  type Inventory,
  type InventoryOptions,
  type StockLevel,
  type StockHold,
  type StockLine,
  type StockMovement,
  type Reservation,
  type ReserveResult,
  type CommitResult,
  type Shortage,
} from "./inventory";
export {
  createOrderRepo,
  dataOrderStore,
  publicView,
  summarize,
  canTransition,
  OrderTransitionError,
  OrderNotFoundError,
  RefundInProgressError,
  REFUND_HOLD_MS,
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
  ORDERS,
  ORDERS_BY_TIME,
  ORDERS_BY_EMAIL,
  type OrderRepo,
  type OrderRepoOptions,
  type OrderStatus,
  type OrderEvent,
  type OrderNote,
  type OrderTracking,
  type OrderPayment,
  type OrderRefund,
  type StoredOrder,
  type OrderSummary,
  type PublicOrderView,
  type OrderChange,
  type OrderListQuery,
} from "./orders";
export { quoteStockLines, type CheckoutStockOptions } from "./checkout-stock";
export {
  createReturnRepo,
  allocateDiscount,
  chargedPerLine,
  unitShareRefund,
  refundForReturn,
  RETURNS,
  RETURNS_BY_ORDER,
  type ReturnRepo,
  type ReturnRepoOptions,
  type ReturnRequest,
  type ReturnLine,
  type ReturnStatus,
  type ReturnErrorCode,
} from "./returns";
export {
  orderStatusMessage,
  kindForOrderEvent,
  kindForReturn,
  statusNotifier,
  resendStatusNotifier,
  type StatusMessage,
  type StatusMessageKind,
  type StatusMessageOptions,
  type SendMail,
  type ResendStatusNotifierOptions,
} from "./status-notify";
export type { InvoiceProvider, InvoiceKind, IssuedInvoice, MarketplaceAdapter, MarketplaceOrder, MarketplaceProductMapping } from "./providers";
export * from "./carriers";
export * from "./shipping";
