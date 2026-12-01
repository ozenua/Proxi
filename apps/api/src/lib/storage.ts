import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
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
