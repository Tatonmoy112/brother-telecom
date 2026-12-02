import { describe, expect, it } from "vitest";

import { startApp } from "../support/app.js";

import { ProbeController } from "./probe.controller.js";

// Every request gets an ID (document 07 §1) and a context that follows it through the code.

const server = await startApp({ controllers: [ProbeController] });

const GENERATED_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("the request ID", () => {
  it("is created for a request that brings none, and returned in the response", async () => {
    const response = await server.http().get("/api/v1/probe/context");

    expect(response.status).toBe(200);
    expect(response.headers["x-request-id"]).toMatch(GENERATED_ID);
    expect(response.body).toMatchObject({ requestId: response.headers["x-request-id"] });
  });

  it("is different for every request", async () => {
    const responses = await Promise.all(
      Array.from({ length: 20 }, () => server.http().get("/api/v1/probe/context")),
    );

    expect(new Set(responses.map((each) => each.headers["x-request-id"])).size).toBe(20);
  });

  it.each(["01JE4Z8QW3ABCDEFGH", "proxy-12345678", "a".repeat(8), `${"A1-b2".repeat(12)}abcd`])(
    "is taken from the proxy when well-formed: %s",
    async (id) => {
      const response = await server.http().get("/api/v1/probe/context").set("X-Request-Id", id);

      expect(response.headers["x-request-id"]).toBe(id);
      expect(response.body).toMatchObject({ requestId: id });
    },
  );

  it.each([
    ["too short", "abc1234"],
    ["too long", "a".repeat(65)],
    ["far too long", "a".repeat(500)],
    ["with a space", "abc 12345678"],
    ["with markup", "<script>alert(1)</script>"],
    ["with a quote", 'abcdefgh"onload="x'],
    ["with a slash", "../../etc/passwd"],
    ["with an underscore", "abc_12345678"],
    ["not ASCII", "অনুরোধ-12345678"],
  ])("is replaced when the one sent is %s", async (_name, id) => {
    const response = await server
      .http()
      .get("/api/v1/probe/context")
      // Header bytes as a client could really send them: UTF-8, read by Node.js as Latin-1.
      .set("X-Request-Id", Buffer.from(id, "utf8").toString("latin1"));

    expect(response.status).toBe(200);
    expect(response.headers["x-request-id"]).toMatch(GENERATED_ID);
  });

  it("is on the response of a route that does not exist, and in its error body", async () => {
    const response = await server.http().get("/api/v1/no/such/route");

    expect(response.status).toBe(404);
    expect(response.headers["x-request-id"]).toMatch(GENERATED_ID);
    expect(response.body).toMatchObject({ requestId: response.headers["x-request-id"] });
  });

  it("is on the response of a failure, in its error body, and on its log line", async () => {
    const response = await server.http().get("/api/v1/probe/throw/type-error");
    const id = response.headers["x-request-id"]!;

    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({ requestId: id });
    expect(server.logs().filter((line) => line["requestId"] === id).length).toBeGreaterThan(0);
  });
});

describe("the request context", () => {
  it("still belongs to the request after waiting and after a database call", async () => {
    const response = await server
      .http()
      .get("/api/v1/probe/context/later")
      .set("X-Request-Id", "later-12345678");

    expect(response.body).toMatchObject({ requestId: "later-12345678" });
  });

  it("never leaks from one request into another running at the same time", async () => {
    const ids = Array.from(
      { length: 200 },
      (_unused, index) => `parallel-${String(index).padStart(4, "0")}`,
    );

    const responses = await Promise.all(
      ids.map((id) => server.http().get("/api/v1/probe/context/later").set("X-Request-Id", id)),
    );

    expect(responses.map((each) => (each.body as { requestId: string }).requestId)).toEqual(ids);
  });

  it("takes the client address from the one hop the proxy adds", async () => {
    const response = await server
      .http()
      .get("/api/v1/probe/context")
      .set("X-Forwarded-For", "203.0.113.7");

    expect(response.body).toMatchObject({ ip: "203.0.113.7" });
  });

  it("ignores an address the client claimed for itself in front of the proxy's", async () => {
    const response = await server
      .http()
      .get("/api/v1/probe/context")
      .set("X-Forwarded-For", "10.0.0.1, 198.51.100.9, 203.0.113.7");

    expect(response.body).toMatchObject({ ip: "203.0.113.7" });
  });
});

describe("the frame around every route", () => {
  it("serves business routes under /api/v1 only", async () => {
    expect((await server.http().get("/api/v1/probe/things/42")).status).toBe(200);
    expect((await server.http().get("/probe/things/42")).status).toBe(404);
    expect((await server.http().get("/api/probe/things/42")).status).toBe(404);
  });

  it("tells the browser never to store an API response", async () => {
    const ok = await server.http().get("/api/v1/probe/things/42");
    const failed = await server.http().get("/api/v1/probe/throw/app");
    const missing = await server.http().get("/api/v1/nothing");

    for (const response of [ok, failed, missing]) {
      expect(response.headers["cache-control"]).toBe("no-store");
    }
  });

  it("does not say what software it runs on", async () => {
    const response = await server.http().get("/api/v1/probe/things/42");

    expect(response.headers["x-powered-by"]).toBeUndefined();
    expect(response.headers["server"]).toBeUndefined();
  });

  it("sends the defensive headers", async () => {
    const response = await server.http().get("/api/v1/probe/things/42");

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBe("DENY");
    expect(response.headers["content-security-policy"]).toBe(
      "default-src 'none';frame-ancestors 'none'",
    );
  });

  it("accepts a JSON body of exactly one megabyte", async () => {
    const overhead = '{"text":""}'.length;
    const body = JSON.stringify({ text: "x".repeat(1_048_576 - overhead) });

    const response = await server
      .http()
      .post("/api/v1/probe/echo")
      .set("Content-Type", "application/json")
      .send(body);

    expect(body.length).toBe(1_048_576);
    expect(response.status).toBe(201);
  });
});
