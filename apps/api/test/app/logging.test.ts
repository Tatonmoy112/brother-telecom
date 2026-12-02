import { describe, expect, it } from "vitest";

import { startApp } from "../support/app.js";
import type { LogLine, TestApp } from "../support/app.js";

import { ProbeController } from "./probe.controller.js";

// NFR-OPS-01: one JSON line per request, traceable by its ID, and never a password, a session
// token or personal data (document 05 B.6, document 11 §7).

const server = await startApp({ controllers: [ProbeController] });

const linesFor = (app: TestApp, requestId: string): readonly LogLine[] =>
  app.logs().filter((line) => line["requestId"] === requestId);

describe("the request log", () => {
  it("writes one line per request with what an operator needs", async () => {
    await server.http().get("/api/v1/probe/things/42").set("X-Request-Id", "log-line-0001");

    const lines = linesFor(server, "log-line-0001");

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 30,
      msg: "request",
      requestId: "log-line-0001",
      method: "GET",
      route: "/api/v1/probe/things/:id",
      status: 200,
      release: "test-release",
    });
    expect(lines[0]?.["durationMs"]).toBeTypeOf("number");
    expect(lines[0]?.["durationMs"]).toBeGreaterThanOrEqual(0);
    expect(typeof lines[0]?.["time"]).toBe("string");
  });

  it("logs the route as its pattern, not the address with its IDs", async () => {
    await server
      .http()
      .get("/api/v1/probe/things/8d3f1c2a-secret-customer-id")
      .set("X-Request-Id", "log-line-0002");

    expect(linesFor(server, "log-line-0002")[0]?.["route"]).toBe("/api/v1/probe/things/:id");
    expect(server.logText()).not.toContain("8d3f1c2a-secret-customer-id");
  });

  it("logs an address that matched no route without repeating it", async () => {
    await server
      .http()
      .get("/api/v1/customers/by-mobile/01711111111")
      .set("X-Request-Id", "log-line-0003");

    expect(linesFor(server, "log-line-0003")[0]).toMatchObject({ route: "unmatched", status: 404 });
    expect(server.logText()).not.toContain("01711111111");
  });

  it("never writes a cookie, a token, a body or a query string", async () => {
    await server
      .http()
      .post("/api/v1/probe/echo?q=01799999999&name=Rahim+Uddin")
      .set("X-Request-Id", "log-line-0004")
      .set("Cookie", "bt_session=session-token-value-abc123")
      .set("Authorization", "Bearer bearer-token-value-xyz789")
      .set("X-Forwarded-For", "203.0.113.77")
      .send({ login: "owner", password: "correct horse battery staple", phone: "01788888888" });

    const text = server.logText();

    expect(linesFor(server, "log-line-0004")).toHaveLength(1);
    for (const secret of [
      "session-token-value-abc123",
      "bearer-token-value-xyz789",
      "correct horse battery staple",
      "01788888888",
      "01799999999",
      "Rahim",
      "bt_session",
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("writes the detail of a database failure without the values that were sent", async () => {
    await server.http().get("/api/v1/probe/throw/sql").set("X-Request-Id", "log-line-0005");
    await server.http().get("/api/v1/probe/throw/check").set("X-Request-Id", "log-line-0006");
    await server.http().get("/api/v1/probe/throw/duplicate").set("X-Request-Id", "log-line-0007");

    const text = server.logText();

    expect(linesFor(server, "log-line-0005").some((line) => line["msg"] === "request failed")).toBe(
      true,
    );
    for (const secret of [
      "hunter2secret",
      "Private Person",
      "Secret Street",
      "not-a-mobile",
      "01711111111",
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("marks the level by the outcome: info for 2xx and 4xx, error for 5xx", async () => {
    await server.http().get("/api/v1/probe/throw/app").set("X-Request-Id", "log-line-0008");
    await server.http().get("/api/v1/probe/throw/type-error").set("X-Request-Id", "log-line-0009");

    const refused = linesFor(server, "log-line-0008").find((line) => line["msg"] === "request");
    const failed = linesFor(server, "log-line-0009").find((line) => line["msg"] === "request");

    expect(refused).toMatchObject({ level: 30, status: 409, code: "DEVICE_NOT_AVAILABLE" });
    expect(failed).toMatchObject({ level: 50, status: 500, code: "INTERNAL_ERROR" });
  });

  it("keeps the stack of a programming error, so it can be found", async () => {
    await server.http().get("/api/v1/probe/throw/type-error").set("X-Request-Id", "log-line-0010");

    const failure = linesFor(server, "log-line-0010").find(
      (line) => line["msg"] === "request failed",
    );

    expect(JSON.stringify(failure)).toContain("probe.controller");
    expect(JSON.stringify(failure)).toContain("TypeError");
  });

  it("logs health checks quietly, so a monitor does not fill the log", async () => {
    await server.http().get("/api/health/live").set("X-Request-Id", "log-line-0011");

    expect(linesFor(server, "log-line-0011")[0]).toMatchObject({ level: 20, status: 200 });
  });

  it("writes nothing for health checks at the default level", async () => {
    const quiet = await startApp({ env: { LOG_LEVEL: "info" } });

    await quiet.http().get("/api/health/live").set("X-Request-Id", "log-line-0012");
    await quiet.http().get("/api/v1/nothing").set("X-Request-Id", "log-line-0013");

    expect(linesFor(quiet, "log-line-0012")).toHaveLength(0);
    expect(linesFor(quiet, "log-line-0013")).toHaveLength(1);
  });

  it("writes nothing at all when logging is switched off", async () => {
    const silent = await startApp({ env: { LOG_LEVEL: "silent" }, controllers: [ProbeController] });

    await silent.http().get("/api/v1/probe/throw/type-error");

    expect(silent.logText()).toBe("");
  });

  it("writes every line as one JSON object on its own line", async () => {
    await server.http().get("/api/v1/probe/throw/string");

    for (const line of server.logText().split("\n").filter(Boolean)) {
      expect(() => JSON.parse(line) as unknown).not.toThrow();
    }
  });
});
