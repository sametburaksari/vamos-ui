// Shared bits for the store pages: settings, locale and messages.
import { getSettings } from "./site";
import { storeMessages } from "../store-messages";

export async function storePage() {
  const settings = await getSettings();
  const locale = settings?.defaultLocale ?? "en";
  return { settings, locale, t: storeMessages(locale) };
}
