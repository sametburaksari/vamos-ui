/**
 * Geliver shipment (`statusCode` + `trackingStatus`) → the store's `ShipmentStatus`. Ported from
 * vMarketing geliver/status.ts; its `label_ready` becomes `created` and `failed` becomes `exception`.
 *
 * The exact `trackingStatusCode` / `trackingSubStatusCode` values are documented on a
 * client-rendered page the source could not read (NOT verified); the API mirrors the Shippo model,
 * so its vocabulary is used (PRE_TRANSIT / TRANSIT / DELIVERED / RETURNED / FAILURE), matched
 * case-insensitively; unknown values degrade to the safest state.
 */
import type { ShipmentStatus } from "@vamos-ui/react/commerce";
import type { GeliverShipment, GeliverTracking } from "./types";

const norm = (v: string | null | undefined) => (v ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");

const RETURN_SUBS = new Set(["RETURN_TO_SENDER", "PACKAGE_RETURNED", "RETURNED"]);
const FAILED_SUBS = new Set(["PACKAGE_LOST", "PACKAGE_DAMAGED", "PACKAGE_DISPOSED", "ADDRESS_ISSUE"]);
const PICKED_UP_SUBS = new Set(["PACKAGE_ACCEPTED", "PICKED_UP", "PACKAGE_RECEIVED"]);
const OUT_FOR_DELIVERY_SUBS = new Set(["OUT_FOR_DELIVERY", "DELIVERY_ATTEMPTED", "DELIVERY_SCHEDULED", "NOTICE_LEFT"]);

/** Status from a tracking block alone; null when it says nothing yet. */
export function mapTrackingStatus(tracking: GeliverTracking | null | undefined): ShipmentStatus | null {
  if (!tracking) return null;
  const code = norm(tracking.trackingStatusCode);
  const sub = norm(tracking.trackingSubStatusCode);
  if (code === "DELIVERED" || sub === "DELIVERED") return "delivered";
  if (code === "RETURNED" || RETURN_SUBS.has(sub)) return "returned";
  if (code === "FAILURE" || code === "FAILED" || FAILED_SUBS.has(sub)) return "exception";
  if (code === "CANCELLED" || code === "CANCELED") return "cancelled";
  if (OUT_FOR_DELIVERY_SUBS.has(sub) || code === "OUT_FOR_DELIVERY") return "out_for_delivery";
  if (code === "TRANSIT" || code === "IN_TRANSIT") return PICKED_UP_SUBS.has(sub) ? "picked_up" : "in_transit";
  if (code === "PRE_TRANSIT") return PICKED_UP_SUBS.has(sub) ? "picked_up" : null;
  return null;
}

/** Whole shipment → status. Order: cancellation, tracking, created. */
export function mapGeliverShipmentStatus(shipment: Pick<GeliverShipment, "statusCode" | "trackingStatus">): ShipmentStatus {
  if (norm(shipment.statusCode).includes("CANCEL")) return "cancelled";
  return mapTrackingStatus(shipment.trackingStatus) ?? "created";
}
