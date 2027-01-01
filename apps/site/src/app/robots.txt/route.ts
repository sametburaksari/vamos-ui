import { robotsTxt } from "@vamos-ui/builder/server";
import { store } from "@/lib/server/data";
import { getSettings, originFor } from "@/lib/server/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  // The store's private steps stay out of search results too.
  const body = await robotsTxt(store(), { baseUrl: originFor(req, await getSettings()), extra: ["Disallow: /cart", "Disallow: /checkout", "Disallow: /api/"] });
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
}
