import { randomBytes } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { createMemoryStorage } from "../../src/modules/files/services/memory-storage.js";
import { createS3Storage } from "../../src/modules/files/services/s3-storage.js";
import type { StoragePort } from "../../src/modules/files/services/storage.port.js";
import { parseConfig } from "../../src/platform/config/config.js";
import { testEnv } from "../support/app.js";

// The storage port of ADR-0014 and its two adapters. The S3 adapter is tested against the local
// S3 mock of `pnpm services:up`, in a bucket of its own that it creates when missing.

const bucket = `bt-test-${randomBytes(6).toString("hex")}`;
const config = parseConfig(testEnv({ S3_BUCKET: bucket }));

const adapters: [string, () => StoragePort][] = [
  ["the memory adapter", () => createMemoryStorage()],
  ["the S3 adapter", () => createS3Storage(config.storage, { canCreateBucket: true })],
];

describe.each(adapters)("%s", (_name, create) => {
  const storage = create();
  const key = (): string => `images/logo/${randomBytes(32).toString("hex")}.png`;

  // While the whole suite runs, the local S3 mock can take longer than the adapter's time limit
  // to create the bucket and answer its first write. That is the mock being busy, not the adapter
  // being wrong, so the first write is tried until it is through before anything is measured.
  beforeAll(async () => {
    const attempts = 3;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        await storage.put(key(), Buffer.from("ready"), "image/png");
        return;
      } catch (error) {
        if (attempt === attempts) {
          throw error;
        }
      }
    }
  }, 60_000);

  it("gives back exactly the bytes it was given", async () => {
    const name = key();
    const bytes = randomBytes(5000);

    await storage.put(name, bytes, "image/png");

    expect((await storage.get(name))?.equals(bytes)).toBe(true);
  });

  it("answers undefined for an object it does not hold", async () => {
    expect(await storage.get(key())).toBeUndefined();
  });

  it("accepts the same name twice, and keeps what was put last", async () => {
    const name = key();

    await storage.put(name, Buffer.from("first"), "image/png");
    await storage.put(name, Buffer.from("second"), "image/png");

    expect((await storage.get(name))?.toString()).toBe("second");
  });

  it("deletes an object, and deleting it again is no error", async () => {
    const name = key();
    await storage.put(name, Buffer.from("to go"), "image/png");

    await storage.delete(name);
    await storage.delete(name);

    expect(await storage.get(name)).toBeUndefined();
  });

  it("keeps objects apart by their whole name", async () => {
    const [one, other] = [key(), key()];

    await storage.put(one, Buffer.from("one"), "image/png");
    await storage.put(other, Buffer.from("other"), "image/jpeg");

    expect((await storage.get(one))?.toString()).toBe("one");
    expect((await storage.get(other))?.toString()).toBe("other");
  });
});

describe("the S3 adapter and its bucket", () => {
  it("does not create a missing bucket when it is told not to: the put fails", async () => {
    const missing = parseConfig(
      testEnv({ S3_BUCKET: `bt-none-${randomBytes(6).toString("hex")}` }),
    );
    const storage = createS3Storage(missing.storage, { canCreateBucket: false });

    await expect(storage.put("images/logo/x.png", Buffer.from("x"), "image/png")).rejects.toThrow();
  });

  it("fails, and does not hang, when the storage cannot be reached", async () => {
    const away = parseConfig(testEnv({ S3_ENDPOINT: "http://127.0.0.1:1" }));
    const storage = createS3Storage(away.storage, { canCreateBucket: false });
    const started = Date.now();

    await expect(storage.get("images/logo/x.png")).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 20_000);
});
