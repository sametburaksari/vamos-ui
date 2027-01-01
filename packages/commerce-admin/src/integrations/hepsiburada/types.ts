/** Wire shapes of the Hepsiburada Marketplace API (listing + order services), limited to the fields the adapter reads. Ported from vMarketing. */

export interface HepsiburadaMoney {
  amount: number;
  currency?: string;
}

/** GET /listings/merchantid/{merchantId} */
export interface HepsiburadaListingPage {
  totalCount: number;
  limit: number;
  offset: number;
  listings: HepsiburadaListing[];
}

export interface HepsiburadaListing {
  hepsiburadaSku: string;
  merchantSku: string;
  price: number;
  availableStock: number;
  isSalable?: boolean;
  isSuspended?: boolean;
  isLocked?: boolean;
  isFrozen?: boolean;
  isFulfilledByHB?: boolean;
}

export interface HepsiburadaAddress {
  name?: string | null;
  address?: string | null;
  district?: string | null;
  town?: string | null;
  city?: string | null;
  countryCode?: string | null;
  postalCode?: string | null;
  phoneNumber?: string | null;
  email?: string | null;
}

/** One order line (the order endpoints return lines, not orders). */
export interface HepsiburadaOrderLine {
  id: string;
  orderNumber: string;
  /** Istanbul local or offset ISO date time. */
  orderDate: string;
  status?: string | null;
  /** Hepsiburada SKU. */
  sku?: string | null;
  merchantSku?: string | null;
  productName?: string | null;
  quantity: number;
  /** Unit price. */
  price?: HepsiburadaMoney | null;
  /** Unit price × quantity after merchant discounts. */
  totalPrice?: HepsiburadaMoney | null;
  merchantDiscount?: { totalPrice?: HepsiburadaMoney | null } | null;
  customerName?: string | null;
  customerId?: string | null;
  shippingAddress?: HepsiburadaAddress | null;
  invoice?: { address?: HepsiburadaAddress | null } | null;
  cargoCompany?: string | null;
  lastStatusUpdateDate?: string | null;
}

export interface HepsiburadaPackage {
  packageNumber: string;
  status?: string | null;
  orderDate?: string | null;
  customerName?: string | null;
  cargoCompany?: string | null;
  trackingNumber?: string | null;
  shippingAddress?: HepsiburadaAddress | null;
  lastStatusUpdateDate?: string | null;
  items: HepsiburadaOrderLine[];
}

/** Paged order list; the package lists answer with a bare array. */
export interface HepsiburadaOrderPage<T> {
  totalCount: number;
  limit: number;
  offset: number;
  items: T[];
}

export interface HepsiburadaUploadResponse {
  id: string;
}

export interface HepsiburadaErrorBody {
  message?: string;
  title?: string;
  detail?: string;
  error?: string;
  errors?: ({ message?: string } | string)[] | Record<string, string[]>;
}
