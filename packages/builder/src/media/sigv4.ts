// AWS Signature Version 4 with WebCrypto (S3, Cloudflare R2, MinIO, any S3-compatible store).
// https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html

import { hmacSha256, sha256Hex, toHex } from "../crypto";

export interface SigV4Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface SigV4Options {
  region: string;
  service: string;
  /** Signing time. Default now. */
  date?: Date;
  /**
   * S3 encodes each path segment once; other services encode the (already encoded) path again.
   * Default: true when service is "s3".
   */
  singleEncodePath?: boolean;
}

export interface SignableRequest {
  method: string;
  url: string;
  /** Headers to sign (host is added from the URL when missing). */
  headers?: Record<string, string>;
  /** Hex SHA-256 of the body, or "UNSIGNED-PAYLOAD". Default: hash of the empty string. */
  payloadHash?: string;
}

export const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** RFC 3986 encoding as SigV4 wants it (unreserved: A-Z a-z 0-9 - _ . ~). */
export function uriEncode(s: string): string {
  return Array.from(new TextEncoder().encode(s), (b) => {
    const c = String.fromCharCode(b);
    return /[A-Za-z0-9\-_.~]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
  }).join("");
}

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function amzDate(d: Date): string {
  return d.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

function canonicalUri(pathname: string, single: boolean): string {
  if (single) return pathname.split("/").map((seg) => uriEncode(safeDecode(seg))).join("/") || "/";
  // Non-S3: normalize the path (remove dot segments, duplicate slashes), then encode twice.
  const parts: string[] = [];
  for (const seg of pathname.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  const normalized = "/" + parts.map((seg) => uriEncode(uriEncode(safeDecode(seg)))).join("/") + (pathname.endsWith("/") && parts.length ? "/" : "");
  return normalized;
}

function canonicalQuery(search: string): string {
  if (!search || search === "?") return "";
  const pairs = search
    .replace(/^\?/, "")
    .split("&")
    .filter(Boolean)
    .map((p) => {
      const i = p.indexOf("=");
      const k = i < 0 ? p : p.slice(0, i);
      const v = i < 0 ? "" : p.slice(i + 1);
      return [uriEncode(safeDecode(k.replace(/\+/g, "%20"))), uriEncode(safeDecode(v.replace(/\+/g, "%20")))] as const;
    });
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

export interface SignedParts {
  canonicalRequest: string;
  stringToSign: string;
  signature: string;
  signedHeaders: string;
  credentialScope: string;
  authorization: string;
  /** All headers to send (input headers + host + x-amz-date + token + authorization). */
  headers: Record<string, string>;
}

async function signingKey(secret: string, date: string, region: string, service: string): Promise<Uint8Array> {
  const kDate = await hmacSha256(`AWS4${secret}`, date);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, "aws4_request");
}

/** Signs a request with an `Authorization` header. */
export async function signRequest(req: SignableRequest, creds: SigV4Credentials, opts: SigV4Options): Promise<SignedParts> {
  const url = new URL(req.url);
  const date = opts.date ?? new Date();
  const datetime = amzDate(date);
  const day = datetime.slice(0, 8);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers ?? {})) headers[k.toLowerCase()] = v;
  headers.host ??= url.host;
  headers["x-amz-date"] ??= datetime;
  if (creds.sessionToken) headers["x-amz-security-token"] = creds.sessionToken;
  const payloadHash = req.payloadHash ?? EMPTY_SHA256;

  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n]!.trim().replace(/\s+/g, " ")}\n`).join("");
  const signedHeaders = names.join(";");
  const single = opts.singleEncodePath ?? opts.service === "s3";
  const canonicalRequest = [req.method.toUpperCase(), canonicalUri(url.pathname, single), canonicalQuery(url.search), canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const credentialScope = `${day}/${opts.region}/${opts.service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", datetime, credentialScope, await sha256Hex(canonicalRequest)].join("\n");
  const signature = toHex(await hmacSha256(await signingKey(creds.secretAccessKey, day, opts.region, opts.service), stringToSign));
  const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return { canonicalRequest, stringToSign, signature, signedHeaders, credentialScope, authorization, headers: { ...headers, authorization } };
}

/** A presigned GET/PUT URL (query-string auth, `UNSIGNED-PAYLOAD`). */
export async function presignUrl(req: { method: string; url: string; expiresIn: number }, creds: SigV4Credentials, opts: SigV4Options): Promise<string> {
  const url = new URL(req.url);
  const date = opts.date ?? new Date();
  const datetime = amzDate(date);
  const scope = `${datetime.slice(0, 8)}/${opts.region}/${opts.service}/aws4_request`;
  url.searchParams.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
  url.searchParams.set("X-Amz-Credential", `${creds.accessKeyId}/${scope}`);
  url.searchParams.set("X-Amz-Date", datetime);
  url.searchParams.set("X-Amz-Expires", String(Math.max(1, Math.min(604800, Math.floor(req.expiresIn)))));
  if (creds.sessionToken) url.searchParams.set("X-Amz-Security-Token", creds.sessionToken);
  url.searchParams.set("X-Amz-SignedHeaders", "host");
  const query = url.search.replace(/\+/g, "%20");
  const single = opts.singleEncodePath ?? opts.service === "s3";
  const canonicalRequest = [req.method.toUpperCase(), canonicalUri(url.pathname, single), canonicalQuery(query), `host:${url.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", datetime, scope, await sha256Hex(canonicalRequest)].join("\n");
  const signature = toHex(await hmacSha256(await signingKey(creds.secretAccessKey, datetime.slice(0, 8), opts.region, opts.service), stringToSign));
  return `${url.origin}${url.pathname}?${canonicalQuery(query)}&X-Amz-Signature=${signature}`;
}
