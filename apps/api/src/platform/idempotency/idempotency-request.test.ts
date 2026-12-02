import type { Request } from "express";
import { describe, expect, it } from "vitest";

import { runInRequest, setRequestActor } from "../context/request-context.js";
import { AppError } from "../errors/app-error.js";

import { readIdempotentRequest } from "./idempotency-request.js";
import { hashRequest } from "./request-hash.js";

const USER = "0190a1b2-0000-7000-8000-00000000aaaa";
const KEY = "0190a1b2-0000-7000-8000-00000000bbbb";

/** Only the parts of an HTTP request the function reads. */
const request = (overrides: Record<string, unknown> = {}): Request =>
  ({
    method: "POST",
    path: "/api/v1/sales/42/cancel",
    originalUrl: "/api/v1/sales/42/cancel",
    route: { path: "/api/v1/sales/:id/cancel" },
    headers: { "idempotency-key": KEY },
    body: { reason: "x" },
    ...overrides,
  }) as unknown as Request;

const inRequest = <T>(work: () => T, isSignedIn: boolean): T =>
  runInRequest({ requestId: "req-12345678", ip: "" }, () => {
    if (isSignedIn) {
      setRequestActor(USER);
    }
    return work();
  });

const asUser = <T>(work: () => T): T => inRequest(work, true);

const codeOf = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    if (error instanceof AppError) {
      return error.code;
    }
    throw error;
  }
  return "no error";
};

describe("readIdempotentRequest", () => {
  it("reads the key, the user, the route pattern and the hash of the real request", () => {
    const read = asUser(() => readIdempotentRequest(request()));

    expect(read.userId).toBe(USER);
    expect(read.key).toBe(KEY);
    expect(read.route).toBe("POST /api/v1/sales/:id/cancel");
    expect(
      read.requestHash.equals(
        hashRequest({
          method: "POST",
          path: "/api/v1/sales/42/cancel",
          query: "",
          body: { reason: "x" },
        }),
      ),
    ).toBe(true);
  });

  it("reads a key written in upper case as the same key", () => {
    const read = asUser(() =>
      readIdempotentRequest(request({ headers: { "idempotency-key": KEY.toUpperCase() } })),
    );

    expect(read.key).toBe(KEY);
  });

  it("hashes the real path and query, so two records never share a hash", () => {
    const one = asUser(() => readIdempotentRequest(request()));
    const other = asUser(() =>
      readIdempotentRequest(
        request({ path: "/api/v1/sales/43/cancel", originalUrl: "/api/v1/sales/43/cancel" }),
      ),
    );
    const withQuery = asUser(() =>
      readIdempotentRequest(request({ originalUrl: "/api/v1/sales/42/cancel?dryRun=1" })),
    );

    expect(other.route).toBe(one.route);
    expect(other.requestHash.equals(one.requestHash)).toBe(false);
    expect(withQuery.requestHash.equals(one.requestHash)).toBe(false);
  });

  it("uses the file's hash for an upload", () => {
    const fileHash = Buffer.alloc(32, 7);
    const read = asUser(() => readIdempotentRequest(request({ body: undefined }), { fileHash }));

    expect(
      read.requestHash.equals(
        hashRequest({ method: "POST", path: "/api/v1/sales/42/cancel", query: "", fileHash }),
      ),
    ).toBe(true);
  });

  it.each([
    ["missing", {}],
    ["empty", { "idempotency-key": "" }],
    ["not a UUID", { "idempotency-key": "retry-1" }],
    ["two keys in one header", { "idempotency-key": `${KEY}, ${KEY}` }],
    ["sent twice", { "idempotency-key": [KEY, KEY] }],
    ["a UUID with text after it", { "idempotency-key": `${KEY}; drop` }],
  ])("refuses a key that is %s", (_name, headers) => {
    expect(codeOf(() => asUser(() => readIdempotentRequest(request({ headers }))))).toBe(
      "IDEMPOTENCY_KEY_REQUIRED",
    );
  });

  it("refuses a request nobody is signed in to, before looking at the key", () => {
    expect(
      codeOf(() => inRequest(() => readIdempotentRequest(request({ headers: {} })), false)),
    ).toBe("AUTH_REQUIRED");
  });

  it("fails as a defect on a request that matched no route", () => {
    expect(() => asUser(() => readIdempotentRequest(request({ route: undefined })))).toThrow(
      /route/,
    );
  });
});
