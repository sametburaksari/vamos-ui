/**
 * Wire shapes of the Geliver REST API, trimmed to the fields the adapter reads (ported from vMarketing)
 * or writes. Field names come from the official SDK's generated models
 * (@geliver/sdk 1.3.0, generated from Geliver's OpenAPI document). Decimal
 * values travel as strings in both directions.
 */

/** Every response is wrapped like this; `result: false` is an error even with HTTP 200. */
export interface GeliverEnvelope<T> {
  readonly result?: boolean;
  readonly message?: string;
  readonly code?: string;
  readonly additionalMessage?: string;
  readonly limit?: number;
  readonly page?: number;
  readonly totalRows?: number;
  readonly totalPages?: number;
  readonly data?: T;
}

export interface GeliverAddressInput {
  readonly name: string;
  readonly email: string;
  /** Required for sender and recipient addresses. */
  readonly phone: string;
  readonly address1: string;
  readonly address2?: string;
  readonly countryCode: string;
  readonly cityName: string;
  /** Plate code ("34"); safer to match than the name. */
  readonly cityCode: string;
  readonly districtName: string;
  /** Required for sender addresses, optional for recipients. */
  readonly zip?: string;
  readonly shortName?: string;
}

export interface GeliverAddress extends Partial<GeliverAddressInput> {
  readonly id: string;
  readonly isRecipientAddress?: boolean;
  readonly isDefaultSenderAddress?: boolean;
}

export interface GeliverOrderRef {
  readonly orderNumber: string;
  /** Full store URL (e.g. https://magazam.com). */
  readonly sourceIdentifier?: string;
  readonly sourceCode?: string;
  readonly totalAmount?: string;
  readonly totalAmountCurrency?: string;
}

export interface GeliverParcel {
  readonly length: number | string;
  readonly width: number | string;
  readonly height: number | string;
  readonly weight: number | string;
  readonly distanceUnit?: "cm";
  readonly massUnit?: "kg";
}

export type GeliverRecipient =
  | { readonly recipientAddressID: string }
  | { readonly recipientAddress: GeliverAddressInput };

export type CreateShipmentInput = GeliverParcel &
  GeliverRecipient & {
    readonly senderAddressID: string;
    /** Skip offers and buy with this service directly (e.g. "SURAT_STANDART"). */
    readonly providerServiceCode?: string;
    readonly providerAccountID?: string;
    /** Cash on delivery (kapıda ödeme). */
    readonly productPaymentOnDelivery?: boolean;
    readonly order?: GeliverOrderRef;
  };

export interface GeliverOffer {
  readonly id: string;
  readonly amount?: string;
  readonly amountLocal?: string;
  readonly totalAmount?: string;
  readonly totalAmountLocal?: string;
  readonly currency?: string;
  readonly currencyLocal?: string;
  readonly providerCode?: string;
  readonly providerServiceCode?: string;
  readonly providerAccountID?: string;
  readonly providerAccountName?: string;
  /** Hours (TODO(geliver-docs): unit not stated in the SDK; treated as hours). */
  readonly averageEstimatedTime?: number;
  readonly averageEstimatedTimeHumanReadible?: string;
  readonly minEstimatedTime?: number;
  readonly maxEstimatedTime?: number;
  readonly rating?: string | number;
  readonly isAccepted?: boolean;
  readonly test?: boolean;
}

export interface GeliverOfferList {
  readonly cheapest?: GeliverOffer;
  readonly fastest?: GeliverOffer;
  readonly list?: readonly GeliverOffer[];
  /** 0-100; offers are produced asynchronously. */
  readonly percentageCompleted?: string | number;
  readonly totalOffersRequested?: string | number;
  readonly totalOffersCompleted?: string | number;
}

export interface GeliverTracking {
  readonly trackingStatusCode?: string;
  readonly trackingSubStatusCode?: string;
  readonly statusDetails?: string;
  readonly statusDate?: string;
  readonly locationName?: string;
}

export interface GeliverShipment {
  readonly id: string;
  readonly statusCode?: string;
  readonly test?: boolean;
  readonly offers?: GeliverOfferList;
  readonly acceptedOfferID?: string;
  readonly providerCode?: string;
  readonly providerServiceCode?: string;
  readonly barcode?: string;
  readonly trackingNumber?: string;
  readonly trackingUrl?: string;
  readonly trackingStatus?: GeliverTracking;
  /** PDF/JPG/ZPL label, available after the offer is accepted. */
  readonly labelURL?: string;
  readonly labelFileType?: string;
  /** HTML label. */
  readonly responsiveLabelURL?: string;
  readonly productPaymentOnDelivery?: boolean;
  readonly totalAmount?: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

export interface GeliverTransaction {
  readonly id: string;
  readonly isPayed?: boolean;
  readonly offerID?: string;
  readonly shipmentID?: string;
  readonly shipment?: GeliverShipment;
}

export interface GeliverWebhook {
  readonly id: string;
  readonly url: string;
  readonly type?: string;
  readonly isActive?: boolean;
}

export interface GeliverPriceQuery {
  readonly length: number | string;
  readonly width: number | string;
  readonly height: number | string;
  readonly weight: number | string;
}

export interface GeliverListParams {
  readonly page?: number;
  readonly limit?: number;
  readonly statusFilter?: string;
  readonly orderNumber?: string;
  readonly startDate?: string;
  readonly endDate?: string;
}

export interface GeliverPage<T> {
  readonly data: readonly T[];
  readonly page: number;
  readonly totalPages: number;
  readonly totalRows: number;
}

/** `POST <your url>` body Geliver sends. Event name confirmed by the SDK: "TRACK_UPDATED". */
export interface GeliverWebhookPayload {
  readonly event: string;
  readonly metadata?: string;
  readonly data: GeliverShipment;
}
