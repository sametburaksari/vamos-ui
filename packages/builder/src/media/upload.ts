// Upload validation: allow-listed types (by magic bytes), size and pixel limits, and SVG only when
// explicitly enabled — then sanitized with an element/attribute allow-list.

import { BuilderError } from "../errors";
import { EXTENSIONS, imageSize, sniffType, type SniffedType } from "./sniff";

export interface UploadPolicy {
  /** Allowed types. Default: PNG, JPEG, WebP, GIF, AVIF, PDF. SVG needs `allowSvg` too. */
  allow?: readonly SniffedType[];
  /** Max bytes. Default 10 MB. */
  maxBytes?: number;
  /** Max pixels (width × height) for images; guards decompression bombs. Default 50 MP. */
  maxPixels?: number;
  /** Accept SVG (sanitized). Default false. */
  allowSvg?: boolean;
}

export const DEFAULT_UPLOAD_TYPES: readonly SniffedType[] = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif", "application/pdf"];

export interface ValidatedUpload {
  bytes: Uint8Array;
  mime: SniffedType;
  ext: string;
  width?: number;
  height?: number;
  /** Safe file name stem (`opening-hours`). */
  name: string;
}

const TR_MAP: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "c", Ğ: "g", İ: "i", Ö: "o", Ş: "s", Ü: "u" };

/** URL-safe lowercase slug (Turkish letters transliterated). */
export function slugify(input: string, max = 60): string {
  return input
    .replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => TR_MAP[c] ?? c)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

export function validateUpload(file: { bytes: Uint8Array; filename: string }, policy: UploadPolicy = {}): ValidatedUpload {
  const maxBytes = policy.maxBytes ?? 10 * 1024 * 1024;
  if (file.bytes.byteLength === 0) throw new BuilderError("bad_request", "The file is empty.");
  if (file.bytes.byteLength > maxBytes) throw new BuilderError("payload_too_large", `Files can be at most ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  const mime = sniffType(file.bytes);
  const allow = new Set<SniffedType>(policy.allow ?? DEFAULT_UPLOAD_TYPES);
  if (policy.allowSvg) allow.add("image/svg+xml");
  if (!mime || !allow.has(mime) || (mime === "image/svg+xml" && !policy.allowSvg)) {
    throw new BuilderError("unsupported_media_type", mime === "image/svg+xml" ? "SVG uploads are turned off for this site." : "This file type is not allowed.");
  }
  const name = slugify(file.filename.replace(/\.[A-Za-z0-9]{1,5}$/, "")) || "file";
  if (mime === "image/svg+xml") {
    const clean = sanitizeSvg(new TextDecoder().decode(file.bytes));
    const dims = svgSize(clean);
    return { bytes: new TextEncoder().encode(clean), mime, ext: "svg", name, ...(dims ?? {}) };
  }
  if (mime === "application/pdf") return { bytes: file.bytes, mime, ext: "pdf", name };
  const dims = imageSize(file.bytes, mime);
  if (!dims) throw new BuilderError("unsupported_media_type", "The image could not be read.");
  if (dims.width * dims.height > (policy.maxPixels ?? 50_000_000)) throw new BuilderError("payload_too_large", "The image has too many pixels.");
  return { bytes: file.bytes, mime, ext: EXTENSIONS[mime], name, ...dims };
}

// ---------------------------------------------------------------------------------------------
// SVG sanitizer (allow-list). Rejects DTDs/entities outright; drops scripts, event handlers,
// foreignObject, <style>, external references and anything not on the list.

const SVG_ELEMENTS = new Set(
  "svg g path rect circle ellipse line polyline polygon text tspan textPath defs linearGradient radialGradient stop clipPath mask symbol use title desc pattern marker filter feBlend feColorMatrix feComponentTransfer feComposite feFlood feGaussianBlur feMerge feMergeNode feOffset feFuncA feFuncB feFuncG feFuncR feMorphology feTurbulence feDropShadow"
    .split(" ")
    .map((e) => e.toLowerCase()),
);
/** Elements whose content is dropped with them. */
const DROP_WITH_CONTENT = new Set(["script", "style", "foreignobject", "iframe", "object", "embed", "audio", "video", "canvas", "image", "a", "animate", "set", "animatemotion", "animatetransform", "handler", "listener"]);

const TAG_RE = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=/>"']+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/y;
const ATTR_RE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

function safeAttr(name: string, value: string): boolean {
  const n = name.toLowerCase();
  if (n.startsWith("on")) return false;
  if (!/^[a-z][a-z0-9:-]*$/i.test(name)) return false;
  const v = value.replace(/[\u0000- ]/g, "").toLowerCase();
  if (/javascript:|vbscript:|data:(?!image\/(png|jpe?g|gif|webp);)/.test(v)) return false;
  if (n === "href" || n === "xlink:href") return value.trim().startsWith("#");
  if (n === "style") return !/url\s*\((?!\s*['"]?#)|expression|@import|behavior/i.test(value);
  if (/url\s*\((?!\s*['"]?#)/i.test(value)) return false;
  return true;
}

const escapeAttr = (v: string) => v.replace(/&(?![a-zA-Z]+;|#\d+;|#x[0-9a-fA-F]+;)/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function sanitizeSvg(input: string): string {
  const src = input.replace(/^﻿/, "");
  if (/<!DOCTYPE|<!ENTITY/i.test(src)) throw new BuilderError("unsupported_media_type", "SVG files with a DOCTYPE or entities are not allowed.");
  let out = "";
  let i = 0;
  let skipDepth = 0;
  const stack: string[] = [];
  let sawSvg = false;
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt < 0) {
      if (!skipDepth) out += src.slice(i);
      break;
    }
    if (!skipDepth) out += src.slice(i, lt);
    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4);
      i = end < 0 ? src.length : end + 3;
      continue;
    }
    if (src.startsWith("<?", lt)) {
      const end = src.indexOf("?>", lt + 2);
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt);
      if (!skipDepth) out += escapeAttr(src.slice(lt + 9, end < 0 ? src.length : end));
      i = end < 0 ? src.length : end + 3;
      continue;
    }
    TAG_RE.lastIndex = lt;
    const m = TAG_RE.exec(src);
    if (!m) throw new BuilderError("unsupported_media_type", "The SVG could not be parsed safely.");
    i = TAG_RE.lastIndex;
    const [, closing, rawName, attrs = "", selfClose] = m;
    const name = rawName!.toLowerCase().replace(/^svg:/, "");
    if (closing) {
      if (skipDepth) {
        if (stack[stack.length - 1] === name) {
          stack.pop();
          skipDepth--;
        }
        continue;
      }
      if (stack[stack.length - 1] === name) {
        stack.pop();
        out += `</${rawName}>`;
      }
      continue;
    }
    if (skipDepth || DROP_WITH_CONTENT.has(name) || !SVG_ELEMENTS.has(name)) {
      if (!selfClose) {
        stack.push(name);
        skipDepth++;
      }
      continue;
    }
    if (name === "svg") sawSvg = true;
    let kept = "";
    ATTR_RE.lastIndex = 0;
    for (let a = ATTR_RE.exec(attrs); a; a = ATTR_RE.exec(attrs)) {
      const value = a[2] ?? a[3] ?? a[4] ?? "";
      if (safeAttr(a[1]!, value)) kept += ` ${a[1]}="${escapeAttr(value)}"`;
    }
    out += `<${rawName}${kept}${selfClose ? "/" : ""}>`;
    if (!selfClose) stack.push(name);
  }
  if (!sawSvg) throw new BuilderError("unsupported_media_type", "The file is not an SVG image.");
  return out.trim();
}

function svgSize(svg: string): { width: number; height: number } | null {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? "";
  const num = (n: string) => {
    const v = new RegExp(`\\s${n}="([\\d.]+)(px)?"`).exec(root)?.[1];
    return v ? Math.round(Number(v)) : undefined;
  };
  const w = num("width");
  const h = num("height");
  if (w && h) return { width: w, height: h };
  const vb = /\sviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/i.exec(root);
  return vb ? { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) } : null;
}
