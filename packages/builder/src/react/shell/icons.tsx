"use client";
// Small stroke icons for the admin navigation and actions. Inline SVG (currentColor, 24-unit
// grid) so the builder needs no icon dependency; sized by the kit (`[&_svg]:size-4`).

import * as React from "react";

type IconProps = { className?: string; strokeWidth?: number; "aria-hidden"?: boolean | "true" | "false" };

function icon(name: string, body: React.ReactNode) {
  const C = ({ className, strokeWidth = 1.75, ...rest }: IconProps) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={rest["aria-hidden"] ?? true}
      focusable="false"
    >
      {body}
    </svg>
  );
  C.displayName = `Icon${name}`;
  return C;
}

export const IconDashboard = icon("Dashboard", <><rect x="3.5" y="3.5" width="7" height="8" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.5" /><rect x="3.5" y="14.5" width="7" height="6" rx="1.5" /></>);
export const IconPages = icon("Pages", <><path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8Z" /><path d="M14 3.5V8h4.5" /><path d="M9 13h6M9 16.5h4" /></>);
export const IconSections = icon("Sections", <><rect x="3.5" y="4" width="17" height="6" rx="1.5" /><rect x="3.5" y="14" width="17" height="6" rx="1.5" /></>);
export const IconMenus = icon("Menus", <><path d="M4 6.5h16M4 12h10M4 17.5h13" /></>);
export const IconMedia = icon("Media", <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.75" /><path d="m20.5 16-4.5-4.5L6 19.5" /></>);
export const IconRedirects = icon("Redirects", <><path d="M4 7h11a4 4 0 0 1 0 8H8" /><path d="m11 18-3-3 3-3" /></>);
export const IconUsers = icon("Users", <><circle cx="9" cy="8.5" r="3.25" /><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0" /><path d="M15.5 5.5a3.25 3.25 0 0 1 0 6.25M17.5 14.5a5.5 5.5 0 0 1 3 5" /></>);
export const IconSettings = icon("Settings", <><circle cx="12" cy="12" r="3" /><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M6 18l1.4-1.4M16.6 7.4 18 6" /></>);
export const IconActivity = icon("Activity", <><path d="M3.5 12h4l2.5-6 4 12 2.5-6h4" /></>);
export const IconAccount = icon("Account", <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>);
export const IconSignOut = icon("SignOut", <><path d="M14.5 4.5h3a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-3" /><path d="M10 16.5 5.5 12 10 7.5M5.5 12H15" /></>);
export const IconPlus = icon("Plus", <><path d="M12 5v14M5 12h14" /></>);
export const IconEdit = icon("Edit", <><path d="M4.5 19.5h4l10-10a2.12 2.12 0 0 0-4-4l-10 10Z" /><path d="m13.5 6.5 4 4" /></>);
export const IconClose = icon("Close", <><path d="M6 6l12 12M18 6 6 18" /></>);
export const IconUpload = icon("Upload", <><path d="M12 15.5V4.5M7.5 9 12 4.5 16.5 9" /><path d="M4.5 15v3a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3" /></>);
export const IconExternal = icon("External", <><path d="M14 4.5h5.5V10M19.5 4.5 11 13" /><path d="M17.5 14v4a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4" /></>);
export const IconLanguage = icon("Language", <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.6 3.5 5.4 3.5 8.5s-1.1 5.9-3.5 8.5c-2.4-2.6-3.5-5.4-3.5-8.5s1.1-5.9 3.5-8.5Z" /></>);
export const IconPuzzle = icon("Puzzle", <><path d="M9.5 4.5a2 2 0 0 1 4 0v1.5h4a1 1 0 0 1 1 1v4h-1.5a2 2 0 0 0 0 4h1.5v4a1 1 0 0 1-1 1h-12a1 1 0 0 1-1-1v-4h1.5a2 2 0 0 0 0-4H4.5v-4a1 1 0 0 1 1-1h4Z" /></>);
export const IconStore = icon("Store", <><path d="M4.5 9.5 6 4.5h12l1.5 5" /><path d="M4.5 9.5h15a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0Z" /><path d="M5.5 12v7.5h13V12" /></>);
export const IconOrders = icon("Orders", <><path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2Z" /><path d="M9 8.5h6M9 12h6" /></>);
export const IconBox = icon("Box", <><path d="m12 3.5 8 4v9l-8 4-8-4v-9Z" /><path d="m4 7.5 8 4 8-4M12 11.5v9" /></>);
export const IconChart = icon("Chart", <><path d="M4.5 19.5h15" /><path d="M7.5 16v-5M12 16V7M16.5 16v-8" /></>);
export const IconBoxes = icon("Boxes", <><rect x="3.5" y="12.5" width="7.5" height="7" rx="1" /><rect x="13" y="12.5" width="7.5" height="7" rx="1" /><rect x="8.25" y="4.5" width="7.5" height="7" rx="1" /><path d="M6 12.5v2M15.5 12.5v2M10.75 4.5v2" /></>);
export const IconReturn = icon("Return", <><path d="M9 14.5 4.5 10 9 5.5" /><path d="M4.5 10h10a5 5 0 0 1 0 10H11" /></>);
export const IconTicket = icon("Ticket", <><path d="M3.5 8.5V6a1.5 1.5 0 0 1 1.5-1.5h14A1.5 1.5 0 0 1 20.5 6v2.5a3.5 3.5 0 0 0 0 7V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18v-2.5a3.5 3.5 0 0 0 0-7Z" /><path d="m9.5 14.5 5-5" /><circle cx="9.75" cy="9.75" r=".75" /><circle cx="14.25" cy="14.25" r=".75" /></>);
export const IconTruck = icon("Truck", <><path d="M2.5 6.5h11v10h-11Z" /><path d="M13.5 9.5h4l3 3.5v3.5h-7" /><circle cx="6.5" cy="17.5" r="1.75" /><circle cx="17" cy="17.5" r="1.75" /></>);
export const IconSliders = icon("Sliders", <><path d="M4 6.5h9M17 6.5h3M4 12h3M11 12h9M4 17.5h11M19 17.5h1" /><circle cx="15" cy="6.5" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="17.5" r="2" /></>);
export const IconGlobe = icon("Globe", <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.6 3.5 5.4 3.5 8.5s-1.1 5.9-3.5 8.5M12 3.5C9.6 6.1 8.5 8.9 8.5 12s1.1 5.9 3.5 8.5" /><path d="M5 7.5h14M5 16.5h14" /></>);
export const IconInvoice = icon("Invoice", <><path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8Z" /><path d="M14 3.5V8h4.5" /><path d="M12 10.5v7M14 11.75h-2.75a1.25 1.25 0 0 0 0 2.5h1.5a1.25 1.25 0 0 1 0 2.5H10" /></>);

/** Icons the admin API's nav items can name (`AdminNavItem.icon`). Unknown names fall back to a generic icon. */
export const navIcons: Record<string, ReturnType<typeof icon>> = {
  dashboard: IconDashboard,
  pages: IconPages,
  library: IconSections,
  sections: IconSections,
  menus: IconMenus,
  media: IconMedia,
  redirects: IconRedirects,
  users: IconUsers,
  settings: IconSettings,
  audit: IconActivity,
  activity: IconActivity,
  account: IconAccount,
  store: IconStore,
  shop: IconStore,
  orders: IconOrders,
  receipt: IconOrders,
  products: IconBox,
  package: IconBox,
  inventory: IconBoxes,
  boxes: IconBoxes,
  stock: IconBoxes,
  returns: IconReturn,
  "undo-2": IconReturn,
  coupons: IconTicket,
  ticket: IconTicket,
  "ticket-percent": IconTicket,
  shipping: IconTruck,
  truck: IconTruck,
  sliders: IconSliders,
  "store-settings": IconSliders,
  marketplaces: IconGlobe,
  globe: IconGlobe,
  invoices: IconInvoice,
  "file-text": IconInvoice,
  reports: IconChart,
  chart: IconChart,
  extension: IconPuzzle,
};
