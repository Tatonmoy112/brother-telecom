import { describe, expect, it } from "vitest";

import { hashRequest } from "./request-hash.js";
import type { RequestToHash } from "./request-hash.js";

// The hash decides whether a repeated key is "the same request" (docs/08-lld.md §1.2). Two
// requests that differ in anything a command reads must differ; two that differ only in how the
// same content was written down must not.

const base: RequestToHash = {
  method: "POST",
  path: "/api/v1/sales/0190a1b2-0000-7000-8000-000000000001/cancel",
  query: "",
  body: {
    reason: "Customer changed their mind",
    lines: [{ deviceId: "a", priceMinor: 11_000_000 }],
  },
};

const hex = (request: RequestToHash): string => hashRequest(request).toString("hex");

describe("hashRequest", () => {
  it("gives 32 bytes, the same every time for the same request", () => {
    expect(hashRequest(base)).toHaveLength(32);
    expect(hex(base)).toBe(hex(structuredClone(base)));
  });

  it.each([
    ["the method", { method: "PUT" }],
    ["the path", { path: "/api/v1/sales/0190a1b2-0000-7000-8000-000000000001/return" }],
    ["one ID in the path", { path: "/api/v1/sales/0190a1b2-0000-7000-8000-000000000002/cancel" }],
    ["the query", { query: "dryRun=true" }],
    ["a value in the body", { body: { ...(base.body as object), reason: "Other" } }],
    [
      "a number in the body by one poisha",
      {
        body: {
          reason: "Customer changed their mind",
          lines: [{ deviceId: "a", priceMinor: 11_000_001 }],
        },
      },
    ],
    ["an extra field", { body: { ...(base.body as object), note: "" } }],
    ["a missing field", { body: { reason: "Customer changed their mind" } }],
  ])("differs when %s differs", (_name, change) => {
    expect(hex({ ...base, ...change })).not.toBe(hex(base));
  });

  it("does not differ when only the order of the body's keys differs, at any depth", () => {
    const reordered = {
      lines: [{ priceMinor: 11_000_000, deviceId: "a" }],
      reason: "Customer changed their mind",
    };

    expect(hex({ ...base, body: reordered })).toBe(hex(base));
  });

  it("differs when the order of a list differs: the lines of a sale are ordered", () => {
    const one = { ...base, body: { lines: [{ id: 1 }, { id: 2 }] } };
    const two = { ...base, body: { lines: [{ id: 2 }, { id: 1 }] } };

    expect(hex(one)).not.toBe(hex(two));
  });

  it("does not differ when only the order of the query parameters differs", () => {
    expect(hex({ ...base, query: "b=2&a=1" })).toBe(hex({ ...base, query: "a=1&b=2" }));
    expect(hex({ ...base, query: "?a=1&b=2" })).toBe(hex({ ...base, query: "a=1&b=2" }));
  });

  it("keeps a repeated query parameter's values apart", () => {
    expect(hex({ ...base, query: "a=1&a=2" })).not.toBe(hex({ ...base, query: "a=12" }));
    expect(hex({ ...base, query: "a=1&a=2" })).not.toBe(hex({ ...base, query: "a=1" }));
  });

  it("treats the method without regard to letter case", () => {
    expect(hex({ ...base, method: "post" })).toBe(hex(base));
  });

  it("tells no body, a null body, an empty object, an empty list and an empty text apart", () => {
    const hashes = [undefined, null, {}, [], ""].map((body) => hex({ ...base, body }));

    expect(new Set(hashes).size).toBe(5);
  });

  it("tells values of different types apart", () => {
    const hashes = [1, "1", true, "true", null, "null", [1], { 0: 1 }].map((value) =>
      hex({ ...base, body: { value } }),
    );

    expect(new Set(hashes).size).toBe(8);
  });

  it("cannot be fooled by moving characters between the path, the query and the body", () => {
    const hashes = [
      { ...base, path: "/a", query: "b=c", body: "d" },
      { ...base, path: "/a?b=c", query: "", body: "d" },
      { ...base, path: "/a", query: "", body: "b=cd" },
      { ...base, path: "/a", query: 'b=c","d', body: undefined },
      { ...base, path: '/a","b=c', query: "", body: "d" },
    ].map(hex);

    expect(new Set(hashes).size).toBe(5);
  });

  it("is not confused by text that looks like structure", () => {
    const one = hex({ ...base, body: { a: '","b":"' } });
    const two = hex({ ...base, body: { a: "", b: "" } });

    expect(one).not.toBe(two);
  });

  it("uses a file's own hash in place of a body, for an upload", () => {
    const first = Buffer.alloc(32, 1);
    const second = Buffer.alloc(32, 2);
    const upload = { method: "POST", path: "/api/v1/imports", query: "" };

    expect(hex({ ...upload, fileHash: first })).toBe(
      hex({ ...upload, fileHash: Buffer.alloc(32, 1) }),
    );
    expect(hex({ ...upload, fileHash: first })).not.toBe(hex({ ...upload, fileHash: second }));
    expect(hex({ ...upload, fileHash: first })).not.toBe(
      hex({ ...upload, body: first.toString("hex") }),
    );
  });

  it("writes whole numbers the same whether they arrive as number or bigint", () => {
    expect(hex({ ...base, body: { totalMinor: 11_000_000n } })).toBe(
      hex({ ...base, body: { totalMinor: 11_000_000 } }),
    );
    expect(hex({ ...base, body: { totalMinor: 9_007_199_254_740_993n } })).not.toBe(
      hex({ ...base, body: { totalMinor: 9_007_199_254_740_992n } }),
    );
  });

  it("leaves out a field that is undefined, as JSON does", () => {
    expect(hex({ ...base, body: { a: 1, b: undefined } })).toBe(hex({ ...base, body: { a: 1 } }));
  });

  it.each([
    ["a function", { run: () => 1 }],
    ["a number that is not finite", { ratio: Number.POSITIVE_INFINITY }],
    ["a symbol", { tag: Symbol("x") }],
  ])("refuses a body holding %s, which JSON cannot carry", (_name, body) => {
    expect(() => hashRequest({ ...base, body })).toThrow(TypeError);
  });

  it("handles a large body", () => {
    const lines = Array.from({ length: 5000 }, (_unused, index) => ({
      imei1: String(index).padStart(15, "0"),
    }));

    expect(hashRequest({ ...base, body: { lines } })).toHaveLength(32);
  });
});
