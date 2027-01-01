"use client";
// Store admin screens (client components) for the @vamos-ui/builder admin shell.
//
//   import { commerceAdminUi } from "@vamos-ui/commerce-admin/react";
//   <AdminApp extensions={[commerceAdminUi()]} … />
//
// Every screen talks to the routes of `commerceAdmin()` through the shell's `client.request`.
// Styling is the kit's Tailwind classes: import
// "@vamos-ui/commerce-admin/react/styles.css" in the CSS file that has `@import "tailwindcss"`.
import * as React from "react";
import type { AdminScreen, AdminScreenProps, AdminUiExtension } from "@vamos-ui/builder/react";
import { ApiBaseContext } from "./shared";
import { OverviewScreen } from "./overview";
import { OrdersScreen } from "./orders";
import { OrderDetailScreen } from "./order-detail";
import { ProductsScreen } from "./products";
import { ProductEditorScreen } from "./product-editor";
import { InventoryScreen } from "./inventory";
import { ReturnsScreen } from "./returns";
import { CouponsScreen } from "./coupons";
import { ShippingScreen } from "./shipping";
import { SettingsScreen } from "./settings";
import { InvoicesScreen, MarketplacesScreen } from "./providers";
import { OverviewWidget } from "./widget";
import { commerceMessages } from "./i18n";

export interface CommerceAdminUiOptions {
  /** Where the admin API is mounted (links to packing slips, PDFs, CSV). Default "/admin/api". */
  apiBase?: string;
}

const title = (key: keyof (typeof commerceMessages)["en"]["nav"]) => ({ en: commerceMessages.en.nav[key], tr: commerceMessages.tr.nav[key] });

export function commerceAdminUi(opts: CommerceAdminUiOptions = {}): AdminUiExtension {
  const apiBase = opts.apiBase ?? "/admin/api";
  const wrap = (C: React.ComponentType<AdminScreenProps>): React.ComponentType<AdminScreenProps> => {
    const W = (p: AdminScreenProps) => (
      <ApiBaseContext.Provider value={apiBase}>
        <C {...p} />
      </ApiBaseContext.Provider>
    );
    W.displayName = `Commerce(${C.displayName ?? C.name})`;
    return W;
  };
  const screen = (path: string, key: Parameters<typeof title>[0], C: React.ComponentType<AdminScreenProps>, permission = "commerce.view"): AdminScreen => ({ path, title: title(key), component: wrap(C), permission });
  return {
    id: "commerce",
    screens: [
      screen("", "overview", OverviewScreen),
      screen("orders", "orders", OrdersScreen),
      screen("orders/:id", "orders", OrderDetailScreen),
      screen("products", "products", ProductsScreen),
      screen("products/new", "products", ProductEditorScreen, "commerce.products"),
      screen("products/:id", "products", ProductEditorScreen),
      screen("inventory", "inventory", InventoryScreen),
      screen("returns", "returns", ReturnsScreen),
      screen("coupons", "coupons", CouponsScreen),
      screen("shipping", "shipping", ShippingScreen, "commerce.settings"),
      screen("settings", "settings", SettingsScreen, "commerce.settings"),
      screen("marketplaces", "marketplaces", MarketplacesScreen),
      screen("invoices", "invoices", InvoicesScreen),
    ],
    widgets: [{ id: "commerce-today", title: title("overview"), component: wrap(OverviewWidget), permission: "commerce.view" }],
  };
}

export { commerceApi, type CommerceApi, type Meta, type Overview, type OrderDetail, type ProductRow, type StockRow, type ProductBody } from "./api";
export { commerceMessages, stringsFor, type Strings as CommerceStrings } from "./i18n";
export { buildVariants, toDraft, fromDraft, stockChanges, emptyDraft, type ProductDraft, type VariantDraft } from "./product-draft";
export { OverviewScreen, OrdersScreen, OrderDetailScreen, ProductsScreen, ProductEditorScreen, InventoryScreen, ReturnsScreen, CouponsScreen, ShippingScreen, SettingsScreen, MarketplacesScreen, InvoicesScreen, OverviewWidget };
