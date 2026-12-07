import type { SiteSettings } from "@vamos-ui/builder";

export function Maintenance({ settings, locale, message }: { settings: SiteSettings; locale?: string; message?: string }) {
  const tr = (locale ?? settings.defaultLocale).startsWith("tr");
  return (
    <main id="main" className="grid min-h-dvh place-items-center p-6">
      <div className="max-w-md text-center">
        <p className="text-eyebrow uppercase tracking-[0.08em] text-fg-muted">{settings.name}</p>
        <h1 className="mt-3 text-display-m font-semibold">{tr ? "Kısa bir bakım arası" : "Back soon"}</h1>
        <p className="mt-3 text-fg-muted">{message ?? (tr ? "Site şu an bakımda. Lütfen biraz sonra yeniden deneyin." : "The site is being updated. Please try again in a little while.")}</p>
      </div>
    </main>
  );
}
