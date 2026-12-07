// iyzico posts the payment token here from the buyer's browser (also the test-only fake provider).
import { checkoutHandlers } from "@/lib/server/shop";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(req: Request) {
  const h = await checkoutHandlers();
  if (!h || h.provider === "paytr") return Response.redirect(new URL("/checkout?payment=failed", req.url), 303);
  return h.callback(req);
}
export { handle as GET, handle as POST };
