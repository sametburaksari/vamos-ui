// Contract between the admin shell and the screens other packages add to it
// (@vamos-ui/commerce-admin/react). Owned by the shell; extensions only import types from here.
import type * as React from "react";
import type { AdminClient, SessionInfo } from "../../api/client";

export interface AdminScreenProps {
  /** Route params from the screen's `path` pattern (`orders/:id` → `{ id }`). */
  params: Record<string, string>;
  /** Current query string. */
  query: URLSearchParams;
  /** Typed admin API client; extensions call their own routes with `client.request(method, "/commerce/…", body)`. */
  client: AdminClient;
  session: SessionInfo;
  /** UI locale ("en" | "tr" | …). */
  locale: string;
  /** Client-side navigation inside the admin (`navigate("/admin/commerce/orders/ord_1")`). */
  navigate: (href: string, opts?: { replace?: boolean }) => void;
  /** Admin UI base path (default "/admin"). */
  basePath: string;
}

export interface AdminScreen {
  /** Relative to `{basePath}/{extension id}`: "" (index), "orders", "orders/:id". */
  path: string;
  /** Localized document title. */
  title: string | Record<string, string>;
  component: React.ComponentType<AdminScreenProps>;
  /** Hidden unless the user has it. */
  permission?: string;
}

export interface AdminUiExtension {
  /** Same id as the matching API extension (`AdminExtension.id`). */
  id: string;
  screens: AdminScreen[];
  /** Optional dashboard cards on the admin home. */
  widgets?: { id: string; title: string | Record<string, string>; component: React.ComponentType<AdminScreenProps>; permission?: string }[];
}
