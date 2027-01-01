// How a Next.js (app router) site mounts the admin: two route files plus one client component.
// Exported as text so docs, a CLI scaffold or a README can print them; nothing here imports Next.
//
// 1. app/admin/[[...path]]/admin.tsx — client component (the registry holds React components,
//    which cannot cross the server → client boundary as props, so it is imported here):
//
//      "use client";
//      import { AdminApp } from "@vamos-ui/builder/react";
//      import { siteRegistry } from "@/blocks/registry";
//      import { components } from "@/blocks/components"; // { Image, Link } for the editor canvas
//      export function Admin({ path }: { path: string }) {
//        return <AdminApp basePath="/admin" apiBase="/admin/api" registry={siteRegistry} components={components} initialPath={path} />;
//      }
//
// 2. app/admin/[[...path]]/page.tsx — the UI route (every /admin/* path renders the same app):
//
//      import "@vamos-ui/react/styles.css";
//      import "@vamos-ui/builder/react/styles.css";
//      import { Admin } from "./admin";
//      export const dynamic = "force-dynamic";
//      export const metadata = { robots: { index: false, follow: false } };
//      export default async function Page({ params }: { params: Promise<{ path?: string[] }> }) {
//        const { path = [] } = await params;
//        return <Admin path={`/admin${path.length ? `/${path.join("/")}` : ""}`} />;
//      }
//
// 3. app/admin/api/[...path]/route.ts — the API (see `createAdminApi` in @vamos-ui/builder/server):
//
//      import { createAdminApi } from "@vamos-ui/builder/server";
//      import { store, blobs, mailer } from "@/lib/cms";
//      import { siteRegistry } from "@/blocks/registry";
//      const api = createAdminApi({ store, blobs, registry: siteRegistry, mailer, previewSecret: process.env.PREVIEW_SECRET });
//      export { api as GET, api as POST, api as PUT, api as PATCH, api as DELETE };
//
// Load both stylesheets from the CSS file that has `@import "tailwindcss"`: they carry the
// `@source` lines Tailwind v4 needs to generate the admin's classes. Keep `basePath` here equal to `adminPath` of the API (both
// default to "/admin") so navigation links from the API match the UI routes.

export const nextAdmin = {
  /** `app/admin/[[...path]]/admin.tsx` */
  client: `"use client";
import { AdminApp } from "@vamos-ui/builder/react";
import { siteRegistry } from "@/blocks/registry";

export function Admin({ path }: { path: string }) {
  return <AdminApp basePath="/admin" apiBase="/admin/api" registry={siteRegistry} initialPath={path} />;
}
`,
  /** `app/admin/[[...path]]/page.tsx` */
  page: `import "@vamos-ui/react/styles.css";
import "@vamos-ui/builder/react/styles.css";
import { Admin } from "./admin";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  return <Admin path={\`/admin\${path.length ? \`/\${path.join("/")}\` : ""}\`} />;
}
`,
  /** `app/admin/api/[...path]/route.ts` */
  route: `import { createAdminApi } from "@vamos-ui/builder/server";
import { store, blobs, mailer } from "@/lib/cms";
import { siteRegistry } from "@/blocks/registry";

const api = createAdminApi({ store, blobs, registry: siteRegistry, mailer, previewSecret: process.env.PREVIEW_SECRET });
export { api as GET, api as POST, api as PUT, api as PATCH, api as DELETE };
`,
} as const;
