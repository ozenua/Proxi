import { describe, expect, it } from "vitest";
import { r2Storage } from "../src/lib/storage.js";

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
