// Vectors from AWS: the SigV4 test suite (aws-sig-v4-test-suite: get-vanilla, post-vanilla,
// get-vanilla-query-order-key-case) and the S3 "Signature Calculations for the Authorization
// Header" + "Query String" examples (examplebucket, 20130524T000000Z).
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../crypto";
import { EMPTY_SHA256, presignUrl, signRequest } from "./sigv4";
import { s3Blobs } from "./s3-blobs";

const suiteCreds = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY" };
const suiteOpts = { region: "us-east-1", service: "service", date: new Date("2015-08-30T12:36:00Z") };
const s3Creds = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };
const s3Opts = { region: "us-east-1", service: "s3", date: new Date("2013-05-24T00:00:00Z") };

describe("SigV4 test suite", () => {
  it("get-vanilla", async () => {
    const r = await signRequest({ method: "GET", url: "https://example.amazonaws.com/" }, suiteCreds, suiteOpts);
    expect(r.canonicalRequest).toBe(["GET", "/", "", "host:example.amazonaws.com", "x-amz-date:20150830T123600Z", "", "host;x-amz-date", EMPTY_SHA256].join("\n"));
    expect(r.stringToSign).toBe("AWS4-HMAC-SHA256\n20150830T123600Z\n20150830/us-east-1/service/aws4_request\nbb579772317eb040ac9ed261061d46c1f17a8133879d6129b6e1c25292927e63");
    expect(r.authorization).toBe("AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31");
  });

  it("post-vanilla", async () => {
    const r = await signRequest({ method: "POST", url: "https://example.amazonaws.com/" }, suiteCreds, suiteOpts);
    expect(r.signature).toBe("5da7c1a2acd57cee7505fc6676e4e544621c30862966e37dddb68e92efbe5d6b");
  });

  it("get-vanilla-query-order-key-case", async () => {
    const r = await signRequest({ method: "GET", url: "https://example.amazonaws.com/?Param2=value2&Param1=value1" }, suiteCreds, suiteOpts);
    expect(r.canonicalRequest.split("\n")[2]).toBe("Param1=value1&Param2=value2");
    expect(r.signature).toBe("b97d918cfa904a5beff61c982a1b6f458b799221646efd99d3219ec94cdf2500");
  });
});

describe("S3 examples", () => {
  it("GET object with Range", async () => {
    const r = await signRequest(
      { method: "GET", url: "https://examplebucket.s3.amazonaws.com/test.txt", headers: { Range: "bytes=0-9", "x-amz-content-sha256": EMPTY_SHA256 }, payloadHash: EMPTY_SHA256 },
      s3Creds,
      s3Opts,
    );
    expect(r.signedHeaders).toBe("host;range;x-amz-content-sha256;x-amz-date");
    expect(r.signature).toBe("f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
  });

  it("PUT object (key with $, storage class, Date header)", async () => {
    const payload = await sha256Hex("Welcome to Amazon S3.");
    expect(payload).toBe("44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072");
    const r = await signRequest(
      {
        method: "PUT",
        url: "https://examplebucket.s3.amazonaws.com/test$file.text",
        headers: { Date: "Fri, 24 May 2013 00:00:00 GMT", "x-amz-storage-class": "REDUCED_REDUNDANCY", "x-amz-content-sha256": payload },
        payloadHash: payload,
      },
      s3Creds,
      s3Opts,
    );
    expect(r.canonicalRequest.split("\n")[1]).toBe("/test%24file.text");
    expect(r.signature).toBe("98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd");
  });

  it("GET bucket lifecycle (?lifecycle)", async () => {
    const r = await signRequest({ method: "GET", url: "https://examplebucket.s3.amazonaws.com/?lifecycle", headers: { "x-amz-content-sha256": EMPTY_SHA256 }, payloadHash: EMPTY_SHA256 }, s3Creds, s3Opts);
    expect(r.signature).toBe("fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543");
  });

  it("GET bucket list (?max-keys=2&prefix=J)", async () => {
    const r = await signRequest({ method: "GET", url: "https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J", headers: { "x-amz-content-sha256": EMPTY_SHA256 }, payloadHash: EMPTY_SHA256 }, s3Creds, s3Opts);
    expect(r.signature).toBe("34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7");
  });

  it("presigned GET URL (86400 s)", async () => {
    const url = await presignUrl({ method: "GET", url: "https://examplebucket.s3.amazonaws.com/test.txt", expiresIn: 86400 }, s3Creds, s3Opts);
    expect(url).toContain("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
  });
});

describe("s3Blobs", () => {
  it("sends signed PUT/GET/DELETE requests path-style", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const stored = new Map<string, Uint8Array>();
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const key = new URL(url).pathname;
      if (init.method === "PUT") stored.set(key, new Uint8Array(init.body as Uint8Array));
      if (init.method === "GET") return stored.has(key) ? new Response(stored.get(key)! as BodyInit, { headers: { "content-type": "image/png" } }) : new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
      if (init.method === "DELETE") stored.delete(key);
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;
    const blobs = s3Blobs({ endpoint: "https://acc.r2.cloudflarestorage.com", region: "auto", bucket: "media", accessKeyId: "AKID", secretAccessKey: "secret", fetch: fake, publicBase: "https://cdn.example.com", now: () => new Date("2026-12-07T10:00:00Z") });
    await blobs.put("2026/12/a b.png", new Uint8Array([1, 2, 3]), { contentType: "image/png" }).catch((e) => e);
    // keys with spaces are rejected by the key rule
    expect(calls).toHaveLength(0);
    await blobs.put("2026/12/a.png", new Uint8Array([1, 2, 3]), { contentType: "image/png" });
    const put = calls[0]!;
    expect(put.url).toBe("https://acc.r2.cloudflarestorage.com/media/2026/12/a.png");
    const h = put.init.headers as Record<string, string>;
    expect(h.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/20261207\/auto\/s3\/aws4_request, SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(h["x-amz-content-sha256"]).toBe(await sha256Hex(new Uint8Array([1, 2, 3])));
    expect((await blobs.get("2026/12/a.png"))?.bytes).toEqual(new Uint8Array([1, 2, 3]));
    await blobs.delete("2026/12/a.png");
    expect(await blobs.get("2026/12/a.png")).toBeNull();
    expect(blobs.url("2026/12/a.png")).toBe("https://cdn.example.com/2026/12/a.png");
    expect(await blobs.presign("2026/12/a.png", 60)).toMatch(/X-Amz-Expires=60&X-Amz-SignedHeaders=host&X-Amz-Signature=[0-9a-f]{64}$/);
  });
});
