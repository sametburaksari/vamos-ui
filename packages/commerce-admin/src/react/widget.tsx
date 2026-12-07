"use client";
// Dashboard card on the admin home: today's orders and revenue, what needs preparing.
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import { Skeleton, Stat, StatGroup } from "@vamos-ui/react";
import { AdminLink, ErrorNote, useCommerce, useLoad } from "./shared";

export function OverviewWidget(props: AdminScreenProps) {
  const base = useCommerce(props);
  const { data, error } = useLoad(() => base.api.overview(), [base.api]);
  const ui = useCommerce(props, data?.currency);
  const { t } = ui;
  if (error) return <ErrorNote error={error} t={t} />;
  if (!data) return <Skeleton className="h-20" />;
  return (
    <div className="grid gap-3">
      <StatGroup>
        <Stat label={t.overview.ordersToday} value={data.ordersToday} format="integer" />
        <Stat label={t.overview.revenueToday} value={ui.money(data.revenueToday)} />
        <Stat label={t.overview.toFulfil} value={data.toFulfil} format="integer" />
      </StatGroup>
      <AdminLink ui={ui} to="orders?status=paid">{t.overview.viewAll}</AdminLink>
    </div>
  );
}
