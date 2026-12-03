import { describe, expect, it } from "vitest";
import { r2HttpBucket, r2Storage } from "../src/lib/storage.js";

describe("R2 storage", () => {
  it("round-trips bytes and rejects unsafe keys", async () => {
    const objects = new Map<string, string>();
    const storage = r2Storage({
      async put(key, value) {
        objects.set(key, Buffer.from(value).toString("base64"));
      },
      async get(key) {
        const value = objects.get(key);
        return value === undefined
          ? null
          : { async arrayBuffer() { return Uint8Array.from(Buffer.from(value, "base64")).buffer; } };
      },
      async delete(key) {
        objects.delete(key);
      },
    });

    const bytes = Buffer.from([0, 1, 2, 255]);
    const key = await storage.put("../orders/files", bytes);
    expect(key).toMatch(/^orders\/files\/[a-z0-9_-]+$/i);
    expect(await storage.get(key)).toEqual(bytes);
    await expect(storage.get("../outside")).rejects.toThrow("Invalid storage key");
    await storage.delete(key);
    expect(await storage.get(key)).toBeNull();
  });
});

describe("R2 over the S3 API (Node server)", () => {
  it("signs requests to the bucket endpoint and maps responses", async () => {
    const calls: Array<{ method: string; url: string; auth: string | null; sha: string | null; body: number }> = [];
    const stored = new Map<string, Uint8Array>();
    const fakeFetch = (async (req: Request) => {
      const body = req.method === "PUT" ? new Uint8Array(await req.arrayBuffer()) : new Uint8Array();
      calls.push({ method: req.method, url: req.url, auth: req.headers.get("authorization"), sha: req.headers.get("x-amz-content-sha256"), body: body.length });
      const key = new URL(req.url).pathname;
      if (req.method === "PUT") { stored.set(key, body); return new Response(null, { status: 200 }); }
      if (req.method === "GET") return stored.has(key) ? new Response(stored.get(key)) : new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
      stored.delete(key);
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    const storage = r2Storage(r2HttpBucket({ accountId: "acct123", bucket: "proxi-test-uploads", accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secret", fetchImpl: fakeFetch }));

    const bytes = Buffer.from([1, 2, 3, 4, 5]);
    const key = await storage.put("orders/abc", bytes);
    expect(await storage.get(key)).toEqual(bytes);
    expect(await storage.get("orders/abc/missing")).toBeNull();
    await storage.delete(key);

    expect(calls[0]).toMatchObject({ method: "PUT", url: `https://acct123.r2.cloudflarestorage.com/proxi-test-uploads/${key}`, body: 5 });
    for (const c of calls) {
      expect(c.auth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=.+, Signature=[0-9a-f]{64}$/);
      expect(c.sha).toBeTruthy();
    }
    expect(calls.map((c) => c.method)).toEqual(["PUT", "GET", "GET", "DELETE"]);
    // The secret never appears in what is sent.
    expect(JSON.stringify(calls)).not.toContain("secret\"");
  });

  it("surfaces R2 errors instead of pretending the file is missing", async () => {
    const denied = (async () => new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 })) as typeof fetch;
    const storage = r2Storage(r2HttpBucket({ accountId: "a", bucket: "b", accessKeyId: "k", secretAccessKey: "s", fetchImpl: denied }));
    await expect(storage.get("orders/x")).rejects.toThrow("R2 download failed (403)");
    await expect(storage.put("orders", Buffer.from([1]))).rejects.toThrow("R2 upload failed (403)");
  });
});
