import { sitemapXml } from "@vamos-ui/builder/server";
import { store } from "@/lib/server/data";
import { getSettings, originFor } from "@/lib/server/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const body = await sitemapXml(store(), { baseUrl: originFor(req, await getSettings()) });
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300" } });
}
