// PayTR notification URL (server to server). Set it in the PayTR panel as {SITE_URL}/api/checkout/paytr.
import { checkoutHandlers } from "@/lib/server/shop";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const h = await checkoutHandlers();
  if (!h || h.provider !== "paytr") return new Response("PayTR is not configured", { status: 503 });
  return h.callback(req);
}
