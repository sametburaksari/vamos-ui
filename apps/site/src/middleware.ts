// Runs before every public request (Node.js runtime: it reads the site settings from SQLite).
// - Passes the request path to the public layout (the <html lang> and the UI locale for /tr/… pages).
// - Maintenance mode: visitors get the maintenance page with `503 Service Unavailable` and
//   `Retry-After`, on every public path (pages and store). Signed-in admin users and valid draft
//   preview links see the live site; /admin, /api, /media and robots/sitemap/llms are never blocked.
import { NextResponse, type NextRequest } from "next/server";
import { maintenanceGate, maintenanceHeaders } from "@vamos-ui/builder/server";
import { store } from "@/lib/server/data";
import { env } from "@/lib/server/env";
import { hasAdminSession } from "@/lib/server/site";

/** Path the catch-all page renders the maintenance notice for (kept under the visitor's locale prefix). */
const MAINTENANCE_PATH = "/__maintenance";
const ALWAYS_OPEN = new Set(["/robots.txt", "/sitemap.xml", "/llms.txt"]);

export async function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-site-path", req.nextUrl.pathname);

  const secret = env.previewSecret();
  const gate = await maintenanceGate(store(), req.url, {
    ...(secret ? { previewSecret: secret } : {}),
    exempt: (p) => ALWAYS_OPEN.has(p),
    isEditor: () => hasAdminSession((name) => req.cookies.get(name)?.value),
  });
  if (!gate.active) return NextResponse.next({ request: { headers } });

  // Render the notice through the catch-all page (site theme, locale) and keep the 503 status.
  const first = req.nextUrl.pathname.split("/")[1] ?? "";
  const prefix = first && first !== gate.settings.defaultLocale && gate.settings.locales.includes(first) ? `/${first}` : "";
  const target = new URL(`${prefix}${MAINTENANCE_PATH}`, req.url);
  return NextResponse.rewrite(target, { status: 503, headers: maintenanceHeaders(gate.retryAfter), request: { headers } });
}

export const config = { runtime: "nodejs", matcher: ["/((?!_next/|admin|api/|media/|favicon).*)"] };
