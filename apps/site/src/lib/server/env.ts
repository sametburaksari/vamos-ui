// Environment, read in one place. NODE-ONLY (server code).
import path from "node:path";

const val = (name: string): string | undefined => {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
};

export const env = {
  dataDir: () => path.resolve(val("DATA_DIR") ?? ".data"),
  siteUrl: () => val("SITE_URL")?.replace(/\/+$/, ""),
  orderSecret: () => val("ORDER_SECRET"),
  previewSecret: () => val("PREVIEW_SECRET"),
  setupToken: () => val("ADMIN_SETUP_TOKEN"),
  cronSecret: () => val("COMMERCE_CRON_SECRET"),
  iyzico: () => {
    const apiKey = val("IYZICO_API_KEY");
    const secretKey = val("IYZICO_SECRET_KEY");
    return apiKey && secretKey ? { apiKey, secretKey, mode: val("IYZICO_MODE") === "live" ? ("live" as const) : ("sandbox" as const) } : null;
  },
  paytr: () => {
    const merchantId = val("PAYTR_MERCHANT_ID");
    const merchantKey = val("PAYTR_MERCHANT_KEY");
    const merchantSalt = val("PAYTR_MERCHANT_SALT");
    return merchantId && merchantKey && merchantSalt ? { merchantId, merchantKey, merchantSalt, testMode: val("PAYTR_TEST_MODE") !== "0" } : null;
  },
  resend: () => {
    const apiKey = val("RESEND_API_KEY");
    const from = val("MAIL_FROM");
    return apiKey && from ? { apiKey, from } : null;
  },
  production: () => process.env.NODE_ENV === "production",
};

/**
 * The test-only fake payment provider. On only with VAMOS_FAKE_PAYMENTS=1 outside production; set in
 * production it throws, so the checkout refuses to take orders instead of faking payments.
 */
export function fakePayments(): boolean {
  if (process.env.VAMOS_FAKE_PAYMENTS !== "1") return false;
  if (env.production()) {
    const msg = "VAMOS_FAKE_PAYMENTS=1 is set in production. The fake payment provider is for tests only; payments are refused until you remove it.";
    console.error(`[site] ${msg}`);
    throw new Error(msg);
  }
  return true;
}
