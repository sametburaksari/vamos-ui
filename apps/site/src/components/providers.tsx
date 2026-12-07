"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createVamosNextProvider } from "@vamos-ui/react/next";
import { CartProvider } from "@vamos-ui/react/commerce/cart";
import type { Catalog } from "@vamos-ui/react/commerce";
import { tr } from "@vamos-ui/react/locale/tr";

const Vamos = createVamosNextProvider({ Link, useRouter, usePathname });

export function SiteProviders({ catalog, locale, children }: { catalog: Catalog; locale: string; children: React.ReactNode }) {
  return (
    <Vamos locale={locale} {...(locale.startsWith("tr") ? { messages: tr } : {})}>
      <CartProvider catalog={catalog} storageKey="site-cart" endpoint="/api/checkout">
        {children}
      </CartProvider>
    </Vamos>
  );
}
