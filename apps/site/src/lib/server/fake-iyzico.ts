// TESTS ONLY — a fake iyzico backend. The site's real checkout (`createCheckout`) and refunder
// (`iyzicoRefunder`) run unchanged against it through the client's `fetch` option, so a test order
// goes through the same start → payment page → signed callback → paid → stock commit path as a
// real one. No network, no money. `fakePayments()` (env.ts) gates every use: VAMOS_FAKE_PAYMENTS=1
// and NODE_ENV !== "production".
import { iyzicoSignature, iyzicoTrimPrice, type IyzicoConfig } from "@vamos-ui/react/payments";

export const FAKE_IYZICO = { apiKey: "fake-iyzico-key", secretKey: "fake-iyzico-secret-for-tests-only" } as const;
export const FAKE_PAY_PATH = "/checkout/fake-pay";
export const DECLINE_SUFFIX = ".decline";

interface TokenData {
  b: string;
  c: string;
  p: string;
  pp: string;
  cur: string;
  cb: string;
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url").toString("utf8");

export function readFakeToken(token: string): (TokenData & { declined: boolean }) | null {
  const declined = token.endsWith(DECLINE_SUFFIX);
  const raw = declined ? token.slice(0, -DECLINE_SUFFIX.length) : token;
  if (!raw.startsWith("fake_")) return null;
  try {
    const d = JSON.parse(unb64(raw.slice(5))) as TokenData;
    return typeof d.b === "string" && typeof d.cb === "string" ? { ...d, declined } : null;
  } catch {
    return null;
  }
}

const answer = (body: Record<string, unknown>) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const trim = (v: unknown) => (v === undefined || v === null || v === "" ? "" : iyzicoTrimPrice(String(v)));

export const fakeIyzicoFetch: NonNullable<IyzicoConfig["fetch"]> = async (url, init) => {
  const path = new URL(url).pathname;
  const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
  const secret = FAKE_IYZICO.secretKey;
  const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));

  if (path.endsWith("/checkoutform/initialize/auth/ecom")) {
    const data: TokenData = { b: s(body.basketId), c: s(body.conversationId), p: s(body.price), pp: s(body.paidPrice), cur: s(body.currency) || "TRY", cb: s(body.callbackUrl) };
    const token = `fake_${b64(JSON.stringify(data))}`;
    const paymentPageUrl = new URL(`${FAKE_PAY_PATH}?token=${encodeURIComponent(token)}`, data.cb).toString();
    return answer({ status: "success", token, paymentPageUrl, conversationId: data.c, tokenExpireTime: 1800, signature: await iyzicoSignature(secret, [data.c, token]) });
  }
  if (path.endsWith("/checkoutform/auth/ecom/detail")) {
    const token = s(body.token);
    const d = readFakeToken(token);
    if (!d) return answer({ status: "failure", errorCode: "5000", errorMessage: "Unknown token" });
    const res: Record<string, unknown> = {
      status: "success",
      paymentStatus: d.declined ? "FAILURE" : "SUCCESS",
      paymentId: `fake-${d.b}`,
      currency: d.cur,
      basketId: d.b,
      conversationId: d.c,
      paidPrice: d.pp,
      price: d.p,
      installment: 1,
      fraudStatus: 1,
      token,
    };
    res.signature = await iyzicoSignature(secret, [s(res.paymentStatus), s(res.paymentId), s(res.currency), s(res.basketId), s(res.conversationId), trim(res.paidPrice), trim(res.price), token]);
    return answer(res);
  }
  if (path.endsWith("/v2/payment/refund")) {
    const res: Record<string, unknown> = { status: "success", paymentId: s(body.paymentId), paymentTransactionId: `fake-refund-${Date.now()}`, price: s(body.price), currency: s(body.currency) || "TRY", conversationId: s(body.conversationId) };
    res.signature = await iyzicoSignature(secret, [s(res.paymentId), trim(res.price), s(res.currency), s(res.conversationId)]);
    return answer(res);
  }
  if (path.endsWith("/payment/cancel")) {
    return answer({ status: "success", paymentId: s(body.paymentId), conversationId: s(body.conversationId) });
  }
  return answer({ status: "failure", errorCode: "404", errorMessage: `fake iyzico: ${path} is not faked` });
};

export const fakeIyzicoConfig = (): IyzicoConfig => ({ ...FAKE_IYZICO, mode: "sandbox", baseUrl: "https://fake-iyzico.invalid", fetch: fakeIyzicoFetch });
