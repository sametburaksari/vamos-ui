// Localized fields while editing one content locale. The kit SchemaForm writes a locale map only
// when the value already is one; on a multi-locale site an edit to a plain value in a
// non-default locale must not overwrite the default text, so it is turned into
// `{ [default]: old, [locale]: new }` here.

import { isLocaleMap, mapFields } from "@vamos-ui/react/blocks/schema";
import type { z } from "zod";

const at = (obj: unknown, path: string): unknown => {
  if (!path) return obj;
  let cur = obj;
  for (const k of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
};

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Splits plain → per-locale values for fields the user just changed in a non-default locale.
 * Unchanged fields are left alone. With one site locale (or editing the default) it is a no-op.
 */
export function localizeEdit(schema: z.ZodType, prev: Record<string, unknown>, next: Record<string, unknown>, locale: string, defaultLocale: string): Record<string, unknown> {
  if (locale === defaultLocale) return next;
  return mapFields(schema, next, (v) => {
    if (!v.localized) return;
    if (v.value === undefined || isLocaleMap(v.value)) return "skip";
    const old = at(prev, v.path);
    if (old === undefined || isLocaleMap(old) || same(old, v.value)) return "skip";
    return { replace: { [defaultLocale]: old, [locale]: v.value } };
  }) as Record<string, unknown>;
}
