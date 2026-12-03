import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";
import { randomToken } from "./crypto.js";

/**
 * Object storage for uploaded files. Development keeps bytes on local disk;
 * a Cloudflare R2 (S3-compatible) driver can implement the same interface.
 * Keys are random and never derived from user input.
 */
export interface Storage {
  put(prefix: string, bytes: Buffer): Promise<string>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

type R2BucketLike = {
  put(key: string, value: Uint8Array): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(key: string): Promise<void>;
};

function objectKey(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-z0-9/_-]/gi, "").replace(/^\/+|\/+$/g, "");
  if (!safePrefix) throw new Error("Invalid storage prefix");
  return `${safePrefix}/${randomToken(18)}`;
}

function validateObjectKey(key: string): void {
  if (!/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(key)) throw new Error("Invalid storage key");
}

export function localStorage(root: string): Storage {
  const base = path.resolve(root);
  const resolve = (key: string) => {
    const full = path.resolve(base, key);
    // Defence in depth: keys are generated here, but never escape the root.
    if (!full.startsWith(base + path.sep)) throw new Error("Invalid storage key");
    return full;
  };
  return {
    async put(prefix, bytes) {
      const key = `${prefix.replace(/[^a-z0-9/_-]/gi, "")}/${randomToken(18)}`;
      const full = resolve(key);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, bytes);
      return key;
    },
    async get(key) {
      try {
        return await readFile(resolve(key));
      } catch {
        return null;
      }
    },
    async delete(key) {
      await rm(resolve(key), { force: true });
    },
  };
}

export function r2Storage(bucket: R2BucketLike): Storage {
  return {
    async put(prefix, bytes) {
      const key = objectKey(prefix);
      await bucket.put(key, bytes);
      return key;
    },
    async get(key) {
      validateObjectKey(key);
      const object = await bucket.get(key);
      return object ? Buffer.from(await object.arrayBuffer()) : null;
    },
    async delete(key) {
      validateObjectKey(key);
      await bucket.delete(key);
    },
  };
}

/**
 * Cloudflare R2 over its S3-compatible HTTPS API, for the Node server (the
 * Worker uses the R2 binding instead). Requests are signed with SigV4 by
 * aws4fetch; objects are private and only read back through the API.
 */
export function r2HttpBucket(opts: {
  accountId: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  fetchImpl?: typeof fetch;
}): R2BucketLike {
  const client = new AwsClient({ accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey, service: "s3", region: "auto" });
  const doFetch = opts.fetchImpl ?? fetch;
  const base = `https://${opts.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(opts.bucket)}/`;
  const send = async (method: "PUT" | "GET" | "DELETE", key: string, body?: Uint8Array) => {
    // Exact-size copy. Never use `.buffer` of the input: a Node Buffer is often a
    // view into a shared 8 KB pool, and Buffer#slice doesn't copy, so that would
    // upload unrelated memory along with the file.
    const payload = body ? new Uint8Array(body).buffer : undefined;
    const signed = await client.sign(base + key.split("/").map(encodeURIComponent).join("/"), { method, body: payload });
    return doFetch(signed);
  };
  const fail = async (what: string, res: Response) => {
    // R2 error bodies are XML with a code and message; they never echo credentials.
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`R2 ${what} failed (${res.status}): ${detail}`);
  };
  return {
    async put(key, value) {
      const res = await send("PUT", key, value);
      if (!res.ok) await fail("upload", res);
    },
    async get(key) {
      const res = await send("GET", key);
      if (res.status === 404) return null;
      if (!res.ok) await fail("download", res);
      return { arrayBuffer: () => res.arrayBuffer() };
    },
    async delete(key) {
      const res = await send("DELETE", key);
      if (!res.ok && res.status !== 404) await fail("delete", res);
    },
  };
}

/** In-memory storage for tests. */
export function memoryStorage(): Storage & { size: () => number } {
  const files = new Map<string, Buffer>();
  return {
    async put(prefix, bytes) {
      const key = `${prefix}/${randomToken(18)}`;
      files.set(key, bytes);
      return key;
    },
    async get(key) {
      return files.get(key) ?? null;
    },
    async delete(key) {
      files.delete(key);
    },
    size: () => files.size,
  };
}
