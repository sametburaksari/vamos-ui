/** Wire shapes of the Trendyol Seller API (apigw), limited to the fields the adapter reads. Ported from vMarketing. */

export interface TrendyolPage<T> {
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  content: T[];
}

export interface TrendyolAttribute {
  attributeId?: number;
  attributeName?: string;
  attributeValue?: string;
}

export interface TrendyolProduct {
  id: string;
  productMainId: string;
  productContentId?: number;
  barcode: string;
  stockCode?: string | null;
  title: string;
  brand?: string | null;
  categoryName?: string | null;
  quantity: number;
  listPrice: number;
  salePrice: number;
  vatRate?: number;
  dimensionalWeight?: number;
  currencyType?: string;
  images?: { url: string }[];
  attributes?: TrendyolAttribute[];
  approved?: boolean;
  archived?: boolean;
  onSale?: boolean;
  rejected?: boolean;
  blacklisted?: boolean;
  locked?: boolean;
  lastUpdateDate?: number;
}

export interface TrendyolAddress {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  company?: string;
  address1?: string;
  address2?: string;
  city?: string;
  district?: string;
  postalCode?: string;
  countryCode?: string;
  phone?: string | null;
  fullAddress?: string;
}

export interface TrendyolOrderLine {
  id: number;
  quantity: number;
  productName: string;
  merchantSku?: string | null;
  barcode?: string | null;
  sku?: string | null;
  /** Unit price before discount. */
  amount: number;
  /** Unit price after discount. */
  price: number;
  /** Discount of the whole line. */
  discount: number;
  currencyCode?: string;
  orderLineItemStatusName?: string;
}

export interface TrendyolShipmentPackage {
  id: number;
  orderNumber: string;
  orderDate: number;
  status: string;
  lines: TrendyolOrderLine[];
  grossAmount: number;
  totalDiscount: number;
  totalPrice: number;
  currencyCode?: string;
  customerFirstName?: string | null;
  customerLastName?: string | null;
  customerEmail?: string | null;
  customerId?: number | null;
  shipmentAddress?: TrendyolAddress | null;
  invoiceAddress?: TrendyolAddress | null;
  cargoTrackingNumber?: number | string | null;
  cargoProviderName?: string | null;
  packageHistories?: { createdDate: number; status: string }[];
  lastModifiedDate: number;
}

export interface TrendyolBatchResponse {
  batchRequestId: string;
}

export interface TrendyolErrorBody {
  exception?: string;
  errors?: { key?: string; message?: string }[];
}
