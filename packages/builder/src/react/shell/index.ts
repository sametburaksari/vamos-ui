// Public API of the admin shell (re-exported from @vamos-ui/builder/react).
export { AdminApp, type AdminAppProps } from "./app";
export { useAdmin, type AdminContextValue } from "./context";
export { clientMediaAdapter, toKitAsset, type ClientMediaAdapterOptions } from "./media-adapter";
export { en as shellEn, tr as shellTr, shellMessages, shellMessagesFor, ADMIN_LOCALES, type ShellMessages } from "./messages";
export { adminHref, matchPattern, pickText, relativePath, resolveRoute, type ResolvedRoute, type CoreRouteName } from "./router";
export { nextAdmin } from "./next";
