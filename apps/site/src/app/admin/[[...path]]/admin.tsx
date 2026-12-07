"use client";
// The admin UI: builder shell + page editor + store screens, one client component.
import { AdminApp } from "@vamos-ui/builder/react";
import { commerceAdminUi } from "@vamos-ui/commerce-admin/react";
import { siteRegistry } from "@vamos-ui/react/blocks/registry";

const extensions = [commerceAdminUi()];

export function Admin({ path }: { path: string }) {
  return <AdminApp basePath="/admin" apiBase="/admin/api" registry={siteRegistry} extensions={extensions} initialPath={path} />;
}
