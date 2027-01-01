// POST: start a checkout (kit cart → priced from the database → stock reserved → payment page).
import { checkoutHandlers, paymentsUnavailable } from "@/lib/server/shop";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const h = await checkoutHandlers();
  return h ? h.start(req) : paymentsUnavailable();
}
