import { createIyzicoClient, iyzicoCancelBody, iyzicoRefundBody, iyzicoRefundV2Body, verifyIyzicoRefundSignature } from "./iyzico";
import { createPaytrRefund, PAYTR_REFUND_URL, paytrRefundFields } from "./paytr";
import { toBase64 } from "./crypto";

// Fixture credentials, not real keys. The expected values below are fixed vectors computed once with
// node:crypto from the formulas in the official docs (docs.iyzico.com "Response signature
// validation" + IYZWSv2 auth; dev.paytr.com/iade-api). Live calls are not possible without merchant
// keys, so the request shapes are checked here and the real endpoints remain untested.
const IYZ = { apiKey: "sandbox-fixtureApiKey0000000000000000", secretKey: "sandbox-fixtureSecretKey000000000000" };
const PAYTR = { merchantId: "100000", merchantKey: "fixtureMerchantKey", merchantSalt: "fixtureMerchantSalt" };

describe("iyzico refunds", () => {
  it("builds the v1, v2 and cancel bodies with trimmed prices", () => {
    expect(iyzicoRefundBody({ paymentTransactionId: "tx-1", price: "149.90", ip: "203.0.113.7", reason: "buyer_request" })).toEqual({ locale: "tr", paymentTransactionId: "tx-1", price: "149.9", currency: "TRY", ip: "203.0.113.7", reason: "buyer_request" });
    expect(iyzicoRefundV2Body({ paymentId: "pay-9", price: "100", conversationId: "VB-1" })).toEqual({ locale: "tr", conversationId: "VB-1", paymentId: "pay-9", price: "100.0", currency: "TRY" });
    expect(iyzicoCancelBody({ paymentId: "pay-9", reason: "other", description: "duplicate order" })).toEqual({ locale: "tr", paymentId: "pay-9", reason: "other", description: "duplicate order" });
    expect(() => iyzicoRefundV2Body({ paymentId: "", price: "1" })).toThrow();
    expect(() => iyzicoRefundBody({ paymentTransactionId: "tx", price: "1,5" })).toThrow();
  });

  it("verifies the documented refund signature (fixed vector)", async () => {
    const res = { status: "success", paymentId: "pay-9", price: 149.9, currency: "TRY", conversationId: "VB-1", signature: "896216c2877edf6a34e19c9d3115bb45f8c512d9d6372d74442abb6addab0648" };
    expect(await verifyIyzicoRefundSignature(IYZ.secretKey, res)).toBe(true);
    expect(await verifyIyzicoRefundSignature(IYZ.secretKey, { ...res, price: "149.90" })).toBe(true); // trailing zero trimmed
    expect(await verifyIyzicoRefundSignature(IYZ.secretKey, { ...res, price: "14.99" })).toBe(false);
    expect(await verifyIyzicoRefundSignature(IYZ.secretKey, { ...res, signature: undefined })).toBe(false);
  });

  it("refundV2 posts to /v2/payment/refund with an IYZWSv2 header (fixed vector) and reports ok + signature", async () => {
    const calls: { url: string; headers: Headers; body: string }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      calls.push({ url, headers: new Headers(init.headers), body: String(init.body) });
      return Response.json({ status: "success", paymentId: "pay-9", price: 149.9, currency: "TRY", conversationId: "VB-1", refundHostReference: "ref-1", signature: "896216c2877edf6a34e19c9d3115bb45f8c512d9d6372d74442abb6addab0648" });
    };
    const client = createIyzicoClient({ ...IYZ, fetch, randomKey: () => "rnd123" });
    const r = await client.refundV2({ paymentId: "pay-9", price: "149.90", conversationId: "VB-1", ip: "203.0.113.7" });
    expect(r).toMatchObject({ ok: true, signatureValid: true, paymentId: "pay-9", price: "149.9" });
    expect(calls[0]!.url).toBe("https://sandbox-api.iyzipay.com/v2/payment/refund");
    const sig = "9eac952439082be9872a97c06eca710e0792b153f681aa0d9a161fa7d7121921";
    expect(calls[0]!.headers.get("authorization")).toBe(`IYZWSv2 ${toBase64(`apiKey:${IYZ.apiKey}&randomKey:rnd123&signature:${sig}`)}`);
    expect(calls[0]!.headers.get("x-iyzi-rnd")).toBe("rnd123");
  });

  it("refund (v1) and cancel use their paths; failures come back as ok: false, not thrown", async () => {
    const paths: string[] = [];
    const fetch = async (url: string) => {
      paths.push(new URL(url).pathname);
      return Response.json({ status: "failure", errorCode: "5093", errorMessage: "Cancel is only possible on the payment day" });
    };
    const client = createIyzicoClient({ ...IYZ, fetch });
    expect(await client.refund({ paymentTransactionId: "tx-1", price: "10" })).toMatchObject({ ok: false });
    const c = await client.cancel({ paymentId: "pay-9" });
    expect(c).toMatchObject({ ok: false, errorCode: "5093" });
    expect(c.signatureValid).toBeUndefined();
    expect(paths).toEqual(["/payment/refund", "/payment/cancel"]);
  });
});

describe("PayTR refunds", () => {
  it("signs merchant_id + merchant_oid + return_amount + merchant_salt with merchant_key (fixed vector)", async () => {
    const f = await paytrRefundFields(PAYTR, { merchantOid: "VB261207K7Q3M9XA", amount: "149.9" });
    expect(f).toEqual({ merchant_id: "100000", merchant_oid: "VB261207K7Q3M9XA", return_amount: "149.90", paytr_token: "LxlYZqzyB/E8Ltfu7KUWSkyLf33d3GYf2fSO3gOvTH4=" });
    expect((await paytrRefundFields(PAYTR, { merchantOid: "VB1", amount: "5", referenceNo: "RET1" })).reference_no).toBe("RET1");
    await expect(paytrRefundFields(PAYTR, { merchantOid: "VB-1", amount: "5" })).rejects.toThrow(/merchantOid/);
    await expect(paytrRefundFields(PAYTR, { merchantOid: "VB1", amount: "0" })).rejects.toThrow(/positive/);
    await expect(paytrRefundFields({ ...PAYTR, merchantSalt: "" }, { merchantOid: "VB1", amount: "1" })).rejects.toThrow(/merchantSalt/);
  });

  it("posts the form to /odeme/iade and reads success and error answers", async () => {
    const sent: { url: string; body: string }[] = [];
    let answer: Record<string, unknown> = { status: "success", is_test: 1, merchant_oid: "VB1", return_amount: "149.90", reference_no: "RET1" };
    const fetch = async (url: string, init: RequestInit) => {
      sent.push({ url, body: String(init.body) });
      return Response.json(answer);
    };
    expect(await createPaytrRefund({ ...PAYTR, fetch }, { merchantOid: "VB1", amount: "149.90", referenceNo: "RET1" })).toMatchObject({ ok: true, isTest: true, returnAmount: "149.90", referenceNo: "RET1" });
    expect(sent[0]!.url).toBe(PAYTR_REFUND_URL);
    expect(Object.fromEntries(new URLSearchParams(sent[0]!.body))).toMatchObject({ merchant_oid: "VB1", return_amount: "149.90", reference_no: "RET1" });
    expect(sent[0]!.body).not.toContain(PAYTR.merchantSalt);
    answer = { status: "error", err_no: "006", err_msg: "Toplam iade tutarı sipariş tutarını aşıyor" };
    expect(await createPaytrRefund({ ...PAYTR, fetch }, { merchantOid: "VB1", amount: "9999" })).toMatchObject({ ok: false, errNo: "006" });
  });
});
