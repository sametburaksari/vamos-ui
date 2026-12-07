// @vamos-ui/builder/server — request handlers and public-site helpers. Web-standard APIs only
// (Request/Response, WebCrypto): Next.js route handlers, Cloudflare Workers, Node, Bun, Deno.

export {
  createAdminApi,
  type AdminApi,
  type AdminApiOptions,
  type AdminContext,
  type AdminExtension,
  type AdminHandler,
  type AdminNavItem,
  type AdminRoute,
  type AdminServices,
  type HttpMethod,
  type RouteAccess,
} from "./api/admin-api";
export { json, errorResponse, readJson, type ErrorBody } from "./api/http";
export { createAuth, type Auth, type AuthOptions, type ThrottlePolicy } from "./auth/auth";
export { checkCsrf, parseCookies, serializeCookie, sessionCookieName, clientIp, type CookieOptions } from "./auth/http";
export { resolvePage, sitemapXml, robotsTxt, llmsTxt, defaultPathFor, type ResolveOptions, type ResolveResult, type PublicUrlOptions } from "./public/site";
export { maintenanceGate, maintenanceHeaders, maintenanceResponse, MAINTENANCE_RETRY_AFTER, type MaintenanceGate, type MaintenanceGateOptions } from "./public/maintenance";
export { createPreviewToken, verifyPreviewToken, type PreviewClaims } from "./public/preview";
export { mediaHandler } from "./public/media-handler";
