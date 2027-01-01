import { NotFound, siteLabelsFor } from "@vamos-ui/react/blocks";
import { SiteFrame } from "@/components/site-frame";
import { getSettings } from "@/lib/server/site";

export default async function SiteNotFound() {
  const settings = await getSettings();
  const locale = settings?.defaultLocale ?? "en";
  return (
    <SiteFrame settings={settings} locale={locale}>
      <NotFound kind="404" labels={siteLabelsFor(locale)?.("not-found")} />
    </SiteFrame>
  );
}
