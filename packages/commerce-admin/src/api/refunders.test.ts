import { describe, expect, it } from "vitest";
import type { StoredOrder } from "@vamos-ui/react/commerce/server";
import { iyzicoRefunder, paytrRefunder } from "./refunders";

const order = (o: Partial<StoredOrder> = {}) =>
  ({ id: "ORD7K3Q9X", locale: "tr", quote: { currency: "TRY", total: 1500_00 }, payment: { provider: "iyzico", paidAt: "", paymentId: "12345" }, ...o }) as StoredOrder;

describe("refunders", () => {
  it("iyzico: refund v2 by payment id with a decimal price; cancel voids", async () => {
    const calls: unknown[] = [];
    const client = {
      refundV2: async (req: unknown) => (calls.push(["refundV2", req]), { ok: true, paymentId: "12345", paymentTransactionId: "t-1", raw: {} }),
      cancel: async (req: unknown) => (calls.push(["cancel", req]), { ok: false, errorMessage: "Not same day", raw: {} }),
    };
    const r = iyzicoRefunder(client as never, { ip: "198.51.100.7" });
    expect(await r.refund({ order: order(), amount: 899_90, reference: "rfd1" })).toEqual({ ok: true, ref: "t-1" });
    expect(calls[0]).toEqual(["refundV2", { paymentId: "12345", price: "899.90", currency: "TRY", conversationId: "rfd1", locale: "tr", ip: "198.51.100.7" }]);
    expect(await r.cancel!({ order: order() })).toEqual({ ok: false, error: "Not same day" });
    expect(await r.refund({ order: order({ payment: { provider: "iyzico", paidAt: "" } }), amount: 1, reference: "x" })).toMatchObject({ ok: false });
  });

  it("paytr: posts the signed refund form and reports the provider error", async () => {
    const bodies: string[] = [];
    const fetch = (async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return new Response(JSON.stringify(bodies.length === 1 ? { status: "success", merchant_oid: "ORD7K3Q9X", return_amount: "10.25", reference_no: "rfd1abc" } : { status: "error", err_no: "005", err_msg: "Too much" }));
    }) as unknown as typeof globalThis.fetch;
    const r = paytrRefunder({ merchantId: "100001", merchantKey: "key-not-real", merchantSalt: "salt-not-real", fetch });
    expect(await r.refund({ order: order(), amount: 10_25, reference: "rfd_1abc" })).toEqual({ ok: true, ref: "rfd1abc" });
    const form = new URLSearchParams(bodies[0]);
    expect(form.get("merchant_oid")).toBe("ORD7K3Q9X");
    expect(form.get("return_amount")).toBe("10.25");
    expect(form.get("reference_no")).toBe("rfd1abc");
    expect(form.get("paytr_token")).toBeTruthy();
    expect(await r.refund({ order: order(), amount: 10_00, reference: "r2" })).toEqual({ ok: false, error: "Too much" });
  });
});
