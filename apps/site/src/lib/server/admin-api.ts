// The admin API (`/admin/api/*`): builder core routes + the store admin extension. NODE-ONLY.
import { createAdminApi, type AdminApi } from "@vamos-ui/builder/server";
import { commerceAdmin } from "@vamos-ui/commerce-admin";
import { siteRegistry } from "@vamos-ui/react/blocks/registry";
import { blobs, openData, store } from "./data";
import { env } from "./env";
import { mailer, sendStatusMail } from "./mail";
import { refunders, ORDER_PATH } from "./shop";

const g = globalThis as typeof globalThis & { __vamosAdminApi?: { dir: string; api: AdminApi } };

export function adminApi(): AdminApi {
  const dir = openData().dir;
  if (g.__vamosAdminApi?.dir === dir) return g.__vamosAdminApi.api;
  const preview = env.previewSecret();
  const setupToken = env.setupToken();
  const cronSecret = env.cronSecret();
  const site = env.siteUrl();
  const api = createAdminApi({
    store: store(),
    blobs: blobs(),
    registry: siteRegistry,
    mailer,
    ...(preview ? { previewSecret: preview } : {}),
    ...(setupToken ? { auth: { setupToken } } : {}),
    ...(site ? { publicOrigin: site } : {}),
    extensions: [
      commerceAdmin({
        ...(cronSecret ? { cronSecret } : {}),
        refunders: refunders(),
        mail: { send: sendStatusMail, trackUrl: (o) => `${site ?? ""}${ORDER_PATH}?number=${encodeURIComponent(o.id)}` },
      }),
    ],
    onError: (e) => console.error("[admin api]", e),
  });
  g.__vamosAdminApi = { dir, api };
  return api;
}
