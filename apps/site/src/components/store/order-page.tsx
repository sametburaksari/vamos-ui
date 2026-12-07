"use client";
import { storeMessages } from "@/lib/store-messages";
import { OrderLookup, OrderView } from "./order-lookup";

export function OrderPage({ locale }: { locale: string }) {
  const t = storeMessages(locale);
  return <OrderLookup locale={locale} submitLabel={t.find}>{(order) => <OrderView order={order} locale={locale} />}</OrderLookup>;
}
