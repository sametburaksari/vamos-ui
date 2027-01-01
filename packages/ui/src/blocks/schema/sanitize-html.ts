// Allow-list HTML sanitizer for the `html-embed` block. Pure TypeScript, no DOM, no dependencies:
// runs on the server, at the edge and in tests alike.
//
// RISK: raw HTML is the one place where a page editor can put markup the kit did not design.
// This sanitizer re-serialises the input from tokens, so the output only ever contains the tags
// and attributes listed below, with every text run and attribute value escaped. It removes
// scripts, styles, event handlers (`on*`), `style` attributes, forms, SVG/MathML, `<object>`,
// `<embed>`, comments and every URL that `sanitizeHref` rejects (`javascript:`, `data:` …, also
// hidden behind entities or control characters). Iframes are removed unless their https host is
// explicitly allowed, and allowed ones are sandboxed. It does NOT make third-party widgets that
// need `<script>` work — those belong in the site's script/consent settings, not in page content.
// Keep the `html-embed` block off unless the site owner trusts every editor with this power.

import { sanitizeHref } from "./safety";

export interface SanitizeHtmlOptions {
  /**
   * Hosts whose `https://` iframes are kept (exact host or a subdomain of it), e.g.
   * `["www.youtube-nocookie.com", "calendly.com"]`. Default: none — every iframe is removed.
   */
  allowIframeHosts?: readonly string[];
}

const ALLOWED_TAGS = new Set([
  "a", "abbr", "b", "blockquote", "br", "caption", "cite", "code", "col", "colgroup", "dd", "del", "details", "dfn", "div", "dl", "dt", "em",
  "figcaption", "figure", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "ins", "kbd", "li", "mark", "ol", "p", "pre", "q", "s", "small",
  "span", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "time", "tr", "u", "ul",
]);
const VOID_TAGS = new Set(["br", "hr", "img", "col"]);
/** Removed together with everything inside them. */
const DROP_WITH_CONTENT = new Set([
  "script", "style", "template", "noscript", "object", "embed", "applet", "svg", "math", "textarea", "select", "option", "title", "xmp",
  "noembed", "noframes", "plaintext", "iframe", "frame", "frameset", "head", "audio", "video", "canvas", "dialog",
]);

const GLOBAL_ATTRS = new Set(["title", "lang", "dir", "class"]);
const TAG_ATTRS: Record<string, readonly string[]> = {
  a: ["href", "target", "rel", "hreflang"],
  img: ["src", "alt", "width", "height"],
  td: ["colspan", "rowspan", "headers"],
  th: ["colspan", "rowspan", "headers", "scope", "abbr"],
  col: ["span"],
  colgroup: ["span"],
  ol: ["start", "reversed", "type"],
  li: ["value"],
  time: ["datetime"],
  q: ["cite"],
  blockquote: ["cite"],
  del: ["cite", "datetime"],
  ins: ["cite", "datetime"],
  details: ["open"],
  iframe: ["src", "title", "width", "height", "allowfullscreen"],
};
const URL_ATTRS = new Set(["href", "src", "cite"]);

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", colon: ":", tab: "\t", newline: "\n", sol: "/", period: "." };

/** Decodes numeric and the few named entities that matter for URL checks. */
function decodeEntities(v: string): string {
  return v.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    const named = NAMED[body.toLowerCase()];
    return named ?? m;
  });
}

const escapeText = (s: string) => s.replace(/&(?!(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function safeUrl(raw: string, tag: string, attr: string): string | null {
  const decoded = decodeEntities(raw).trim();
  // An entity we could not decode in front of the path could still spell a scheme.
  const head = decoded.split(/[/?#]/, 1)[0] ?? "";
  if (/&[a-z0-9#]+;?/i.test(head)) return null;
  const safe = sanitizeHref(decoded);
  if (!safe) return null;
  if (tag === "img" && attr === "src" && /^(mailto|tel|sms):/i.test(safe)) return null;
  return safe;
}

function iframeAllowed(src: string, hosts: readonly string[]): boolean {
  if (!hosts.length) return false;
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return hosts.some((h) => {
    const allowed = h.toLowerCase();
    return host === allowed || host.endsWith(`.${allowed}`);
  });
}

interface ParsedTag {
  name: string;
  attrs: [string, string | undefined][];
  end: number;
  selfClosing: boolean;
}

/** Parses a start tag beginning at `<` (index `i`). Returns null when the input ends inside it. */
function parseStartTag(html: string, i: number): ParsedTag | null {
  const nameMatch = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(i, i + 64));
  if (!nameMatch) return null;
  const name = nameMatch[1]!.toLowerCase();
  let p = i + nameMatch[0].length;
  const attrs: [string, string | undefined][] = [];
  const n = html.length;
  while (p < n) {
    while (p < n && /[\s/]/.test(html[p]!)) {
      if (html[p] === "/" && html[p + 1] === ">") return { name, attrs, end: p + 2, selfClosing: true };
      p++;
    }
    if (p >= n) return null;
    if (html[p] === ">") return { name, attrs, end: p + 1, selfClosing: false };
    const an = /^[^\s"'>/=]+/.exec(html.slice(p, p + 256));
    if (!an) {
      p++;
      continue;
    }
    const attrName = an[0].toLowerCase();
    p += an[0].length;
    while (p < n && /\s/.test(html[p]!)) p++;
    let value: string | undefined;
    if (html[p] === "=") {
      p++;
      while (p < n && /\s/.test(html[p]!)) p++;
      const q = html[p];
      if (q === '"' || q === "'") {
        const close = html.indexOf(q, p + 1);
        if (close === -1) return null;
        value = html.slice(p + 1, close);
        p = close + 1;
      } else {
        const uv = /^[^\s>]*/.exec(html.slice(p))![0];
        value = uv;
        p += uv.length;
      }
    }
    attrs.push([attrName, value]);
  }
  return null;
}

/**
 * Cleans untrusted HTML down to a small allow-list of text, list, table, image and link markup.
 *
 * ```ts
 * sanitizeHtml('<p onclick="x()">Hi <script>alert(1)</script><a href="javascript:alert(1)">there</a></p>');
 * // → '<p>Hi <a>there</a></p>'
 * ```
 */
export function sanitizeHtml(input: string, opts: SanitizeHtmlOptions = {}): string {
  const html = String(input ?? "");
  const iframeHosts = opts.allowIframeHosts ?? [];
  const out: string[] = [];
  const stack: string[] = [];
  let i = 0;
  const n = html.length;

  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      out.push(escapeText(html.slice(i)));
      break;
    }
    if (lt > i) out.push(escapeText(html.slice(i, lt)));
    i = lt;

    // Comments, doctype, CDATA, processing instructions: removed.
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (html[i + 1] === "!" || html[i + 1] === "?") {
      const end = html.indexOf(">", i);
      i = end === -1 ? n : end + 1;
      continue;
    }

    // End tag
    const endMatch = /^<\/([a-zA-Z][a-zA-Z0-9-]*)[^>]*>/.exec(html.slice(i, i + 128));
    if (endMatch) {
      const name = endMatch[1]!.toLowerCase();
      i += endMatch[0].length;
      const at = stack.lastIndexOf(name);
      if (at !== -1) while (stack.length > at) out.push(`</${stack.pop()}>`);
      continue;
    }

    const tag = parseStartTag(html, i);
    if (!tag) {
      if (/^<[a-zA-Z]/.test(html.slice(i, i + 2))) break; // unterminated tag at the end: drop the rest
      out.push("&lt;");
      i++;
      continue;
    }
    i = tag.end;

    const isAllowedIframe = tag.name === "iframe" && iframeHosts.length > 0;
    if (DROP_WITH_CONTENT.has(tag.name) && !isAllowedIframe) {
      if (!tag.selfClosing) {
        const close = new RegExp(`</${tag.name}\\s*>`, "i").exec(html.slice(i));
        i = close ? i + close.index + close[0].length : n;
      }
      continue;
    }
    if (!ALLOWED_TAGS.has(tag.name) && !isAllowedIframe) continue; // unknown tag: keep its text, drop the tag

    const allowedAttrs = new Set([...GLOBAL_ATTRS, ...(TAG_ATTRS[tag.name] ?? [])]);
    const parts: string[] = [];
    let newTab = false;
    let iframeSrc: string | null = null;
    for (const [name, raw] of tag.attrs) {
      if (!allowedAttrs.has(name)) continue;
      if (parts.some((p) => p.startsWith(`${name}=`) || p === name)) continue; // first wins, like browsers
      if (raw === undefined) {
        if (name === "reversed" || name === "open" || name === "allowfullscreen") parts.push(name);
        continue;
      }
      let value = decodeEntities(raw);
      if (URL_ATTRS.has(name)) {
        const safe = safeUrl(raw, tag.name, name);
        if (!safe) continue;
        value = safe;
        if (tag.name === "iframe" && name === "src") iframeSrc = safe;
      } else if (name === "target") {
        if (value !== "_blank") continue;
        newTab = true;
      } else if (name === "rel") {
        continue; // set below
      } else if (name === "class") {
        value = value.replace(/[^\w\s-]/g, "").trim();
        if (!value) continue;
      } else if (name === "dir") {
        if (!/^(ltr|rtl|auto)$/i.test(value)) continue;
      } else if (["width", "height", "colspan", "rowspan", "span", "start", "value"].includes(name)) {
        if (!/^-?\d{1,5}$/.test(value.trim())) continue;
      }
      parts.push(`${name}="${escapeAttr(value)}"`);
    }

    if (tag.name === "iframe") {
      if (!iframeSrc || !iframeAllowed(iframeSrc, iframeHosts)) {
        const close = /<\/iframe\s*>/i.exec(html.slice(i));
        i = close ? i + close.index + close[0].length : n;
        continue;
      }
      parts.push('sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"', 'loading="lazy"', 'referrerpolicy="strict-origin-when-cross-origin"');
      if (!parts.some((p) => p.startsWith("title="))) parts.push('title="Embedded content"');
      const close = /<\/iframe\s*>/i.exec(html.slice(i));
      i = close ? i + close.index + close[0].length : n; // iframe content is fallback text: dropped
      out.push(`<iframe ${parts.join(" ")}></iframe>`);
      continue;
    }
    if (tag.name === "a" && newTab) parts.push('rel="noopener noreferrer"');
    if (tag.name === "img") parts.push('loading="lazy"', 'decoding="async"');

    out.push(`<${tag.name}${parts.length ? ` ${parts.join(" ")}` : ""}>`);
    if (!VOID_TAGS.has(tag.name) && !tag.selfClosing) stack.push(tag.name);
    else if (!VOID_TAGS.has(tag.name)) out.push(`</${tag.name}>`);
  }

  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join("");
}
