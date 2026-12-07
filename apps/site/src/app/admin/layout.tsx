import type { Metadata, Viewport } from "next";
import { modeScript } from "@/lib/theme";
import "./admin.css";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin" }, robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// The admin's own look (independent of the public site's theme). The mode toggle in the admin
// header writes `vamos-admin:mode`; this applies it before first paint.
export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-material="solid" data-accent="ocean" data-density="comfortable" data-font="system" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: modeScript("vamos-admin:mode", "system") }} />
      </head>
      <body className="min-h-dvh bg-scene font-sans text-fg">{children}</body>
    </html>
  );
}
