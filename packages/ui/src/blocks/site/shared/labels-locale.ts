// Every site-block dictionary of one language, chosen per block type. Server-safe: no context.
// Some keys mean different things in different families (`priceFrom` is "from" in a pricing table
// and "From {price}" on a product card), so one flat merge would be wrong for one of them.

import { blockLabelsAr, blockLabelsDe, blockLabelsEs, blockLabelsFr, blockLabelsTr } from "../../labels";
import { site1LabelsTr } from "../_kit-1";
import { site2LabelsAr, site2LabelsDe, site2LabelsEs, site2LabelsFr, site2LabelsTr } from "./labels-2";
import { commerceLabelsAr, commerceLabelsDe, commerceLabelsEs, commerceLabelsFr, commerceLabelsTr } from "./labels-commerce";
import { layoutLabelsTr } from "./labels-layout";
import { newsLabelsTr } from "./labels-news";

type Dictionary = Readonly<Record<string, string>>;
type Family = "site" | "news" | "commerce" | "layout";

/** Labels for a block type. Accepted by `renderDoc` and `BlockRenderer` as `labels`. */
export type BlockLabelsResolver = (type: string) => Dictionary | undefined;

const dict = (d: object) => d as Dictionary;

const languages: Record<string, { base: Dictionary[] } & Partial<Record<Family, Dictionary>>> = {
  tr: { base: [dict(blockLabelsTr), dict(site1LabelsTr)], site: dict(site2LabelsTr), news: dict(newsLabelsTr), commerce: dict(commerceLabelsTr), layout: dict(layoutLabelsTr) },
  de: { base: [dict(blockLabelsDe)], site: dict(site2LabelsDe), commerce: dict(commerceLabelsDe) },
  fr: { base: [dict(blockLabelsFr)], site: dict(site2LabelsFr), commerce: dict(commerceLabelsFr) },
  es: { base: [dict(blockLabelsEs)], site: dict(site2LabelsEs), commerce: dict(commerceLabelsEs) },
  ar: { base: [dict(blockLabelsAr)], site: dict(site2LabelsAr), commerce: dict(commerceLabelsAr) },
};

const families: Record<string, Family> = {
  "product-grid": "commerce",
  "review-score": "commerce",
  "news-masthead": "news",
  "featured-posts": "news",
  "post-card": "news",
  "post-block": "news",
  "post-tabs": "news",
  "news-ticker": "news",
  "ad-slot": "news",
  "news-columns": "news",
  "popular-posts": "news",
  "recent-comments": "news",
  "category-counts": "news",
  "follow-counts": "news",
  video: "layout",
  "map-embed": "layout",
};

const cache = new Map<string, Dictionary>();

/**
 * The built-in strings of a language for every site block: pass the result as `labels` to
 * `renderDoc` / `BlockRenderer`. Languages: tr, de, fr, es, ar (region tags work too). Any other
 * language gives `undefined`, so blocks use English. A string a language doesn't have is English.
 *
 * @example <BlockRenderer doc={doc} registry={siteRegistry} locale="tr" labels={siteLabelsFor("tr")} />
 */
export function siteLabelsFor(locale: string): BlockLabelsResolver | undefined {
  const code = locale.toLowerCase().split(/[-_]/)[0]!;
  const lang = Object.hasOwn(languages, code) ? languages[code] : undefined;
  if (!lang) return undefined;
  return (type) => {
    const family = (Object.hasOwn(families, type) ? families[type] : undefined) ?? "site";
    const key = `${code}:${family}`;
    let out = cache.get(key);
    if (!out) {
      // The block's own family goes last, so its meaning of a shared key wins.
      out = Object.assign({}, ...lang.base, ...(["layout", "news", "commerce", "site"] as const).filter((f) => f !== family).map((f) => lang[f]), lang[family]) as Dictionary;
      cache.set(key, out);
    }
    return out;
  };
}
