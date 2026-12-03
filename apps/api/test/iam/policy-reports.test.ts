import type { Response } from "supertest";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { startApp } from "../support/app.js";
import { app as database } from "../support/database.js";
import { cookieOf, createUser, fakeHasher, newAddress, signIn } from "../support/iam.js";
import { codeOf, PASSWORD } from "../support/users.js";

// The receiver of browsers' policy-violation reports (document 07, API-SET-08; document 09 §4,
// SEC-06 and §7, SEC-17; threat T-17). Anyone can reach it without signing in, so it takes little,
// keeps little and never writes a permanent row.

const hasher = fakeHasher();
const server = await startApp({ overrides: [[PASSWORD_HASHER, hasher]] });

const REPORTS = "/api/v1/csp-reports";
const MODERN_TYPE = "application/reports+json";
const LEGACY_TYPE = "application/csp-report";
const LIMIT = 60;
const MAX_BYTES = 8192;

const modern = (body: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: "csp-violation",
  age: 3,
  url: "https://shop.example/sales/new",
  body: {
    documentURL: "http://localhost:3000/sales/new?step=2",
    referrer: "http://localhost:3000/",
    blockedURL: "https://evil.example/x.js?token=1",
    effectiveDirective: "script-src-elem",
    originalPolicy: "default-src 'self'; script-src 'self' 'nonce-abc123'",
    sourceFile: "http://localhost:3000/assets/app.js",
    sample: "alert(document.cookie)",
    disposition: "enforce",
    lineNumber: 14,
    ...body,
  },
});

const LEGACY = {
  "csp-report": {
    "document-uri": "http://localhost:3000/sales/new?step=2",
    "blocked-uri": "https://evil.example/x.js?token=1",
    "effective-directive": "script-src-elem",
    "original-policy": "default-src 'self'; script-src 'self' 'nonce-abc123'",
    "source-file": "http://localhost:3000/assets/app.js",
    "script-sample": "alert(document.cookie)",
    disposition: "enforce",
    "line-number": 14,
  },
};

const KEPT = {
  directive: "script-src-elem",
  blocked: "https://evil.example/x.js",
  document: "/sales/new",
  source: "http://localhost:3000/assets/app.js",
  line: "14",
  disposition: "enforce",
};

type Sending = { readonly ip?: string; readonly type?: string; readonly path?: string };

/** Posts the text as a browser would: from the application's own origin, with the report's type. */
const sendText = (text: string, sending: Sending = {}): Promise<Response> =>
  server
    .http()
    .post(sending.path ?? REPORTS)
    .set("X-Forwarded-For", sending.ip ?? newAddress())
    .set("Content-Type", sending.type ?? MODERN_TYPE)
    .send(text);

const send = (body: unknown, sending: Sending = {}): Promise<Response> =>
  sendText(JSON.stringify(body), sending);

type Row = { kind: string; user_id: string | null; detail: Record<string, string>; at: Date };

/** The events stored from this address. Every test reports from an address of its own. */
const eventsFrom = async (ip: string, kind = "csp_report"): Promise<Row[]> => {
  const found = await database.query<Row>(
    "select kind, user_id, detail, occurred_at as at from security_events where ip = $1::inet and kind = $2",
    [ip, kind],
  );
  return found.rows;
};

/** A body of exactly this many bytes that is a valid report: the filling is in a field not kept. */
const reportOfBytes = (bytes: number): string => {
  const empty = JSON.stringify({
    "csp-report": { ...LEGACY["csp-report"], "original-policy": "" },
  });
  const text = JSON.stringify({
    "csp-report": { ...LEGACY["csp-report"], "original-policy": "p".repeat(bytes - empty.length) },
  });
  expect(Buffer.byteLength(text)).toBe(bytes);
  return text;
};

describe("POST /csp-reports: a report is stored (API-SET-08)", () => {
  it("answers 204 with nothing, and stores one security event", async () => {
    const ip = newAddress();
    const before = Date.now();

    const response = await send([modern()], { ip });

    expect(response.status).toBe(204);
    expect(response.text).toBe("");
    const events = await eventsFrom(ip);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: "csp_report", user_id: null, detail: KEPT });
    expect(events[0]?.at.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(events[0]?.at.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("stores the same from the older format", async () => {
    const ip = newAddress();

    const response = await send(LEGACY, { ip, type: LEGACY_TYPE });

    expect(response.status).toBe(204);
    expect((await eventsFrom(ip)).map((event) => event.detail)).toEqual([KEPT]);
  });

  it.each([MODERN_TYPE, LEGACY_TYPE, "application/json"])(
    "accepts the content type %s",
    async (type) => {
      const ip = newAddress();

      expect((await send(LEGACY, { ip, type })).status).toBe(204);
      expect(await eventsFrom(ip)).toHaveLength(1);
    },
  );

  it("keeps nothing but the reduced fields: no query, no sample, no policy, no referrer", async () => {
    const ip = newAddress();
    const report = modern({
      documentURL: "http://localhost:3000/customers?search=01711000000",
      blockedURL: "https://evil.example/collect?mobile=01711000000#x",
      sample: "customer Karim 01711000000",
    });

    await send([report], { ip });

    const [event] = await eventsFrom(ip);
    const stored = JSON.stringify(event?.detail);
    expect(stored).not.toContain("01711000000");
    expect(stored).not.toContain("Karim");
    expect(stored).not.toContain("nonce-abc123");
    expect(Object.keys(event?.detail ?? {}).sort()).toEqual(Object.keys(KEPT).sort());
  });

  it("writes nothing of the report to the log", async () => {
    const ip = newAddress();

    await send([modern({ sample: "a-sample-only-this-test-sends" })], { ip });

    expect(server.logText()).not.toContain("a-sample-only-this-test-sends");
    expect(server.logText()).not.toContain("nonce-abc123");
  });

  it("stores one event for each violation of a list", async () => {
    const ip = newAddress();
    const reports = ["img-src", "style-src-elem", "connect-src"].map((effectiveDirective) =>
      modern({ effectiveDirective }),
    );

    expect((await send(reports, { ip })).status).toBe(204);

    const directives = (await eventsFrom(ip)).map((event) => event.detail["directive"]);
    expect(directives.sort()).toEqual(["connect-src", "img-src", "style-src-elem"]);
  });

  it("stores at most ten violations of one request", async () => {
    const ip = newAddress();
    const reports = Array.from({ length: 30 }, () => ({
      type: "csp-violation",
      body: { effectiveDirective: "img-src", blockedURL: "inline" },
    }));

    expect((await send(reports, { ip })).status).toBe(204);

    expect(await eventsFrom(ip)).toHaveLength(10);
  });

  it("answers 204 and stores nothing for a list of other reports, or an empty one", async () => {
    const ip = newAddress();

    const other = await send([{ type: "deprecation", body: { id: "websql" } }], { ip });
    const empty = await send([], { ip });

    expect([other.status, empty.status]).toEqual([204, 204]);
    expect(await eventsFrom(ip)).toHaveLength(0);
  });

  it("needs no session, and a session changes nothing: the event names no user", async () => {
    const user = await createUser({ passwordHash: await hasher.hash(PASSWORD) });
    const cookie = cookieOf(await signIn(server, { login: user.login, password: PASSWORD }));
    const ip = newAddress();

    const response = await server
      .http()
      .post(REPORTS)
      .set("X-Forwarded-For", ip)
      .set("Cookie", cookie)
      .set("Content-Type", MODERN_TYPE)
      .send(JSON.stringify([modern()]));

    expect(response.status).toBe(204);
    expect((await eventsFrom(ip)).map((event) => event.user_id)).toEqual([null]);
  });

  it("never writes to the audit history (TC-AUD-08)", async () => {
    const ip = newAddress();

    await send([modern()], { ip });
    await send("not a report", { ip });

    const audit = await database.query("select 1 from audit_log where ip = $1::inet", [ip]);
    expect(audit.rowCount).toBe(0);
  });
});

describe("POST /csp-reports: what is refused", () => {
  it("answers 422 for a body that is not a report", async () => {
    const ip = newAddress();

    const response = await send({ report: "something else" }, { ip });

    expect([response.status, codeOf(response)]).toEqual([422, "VALIDATION_FAILED"]);
    expect(await eventsFrom(ip)).toHaveLength(0);
  });

  it("answers 422 for a content type that is not read", async () => {
    const ip = newAddress();

    const response = await send([modern()], { ip, type: "text/plain" });

    expect(response.status).toBe(422);
    expect(await eventsFrom(ip)).toHaveLength(0);
  });

  it("answers 400 for a body that is not JSON", async () => {
    const ip = newAddress();

    const response = await sendText('[{"type": "csp-violation", ', { ip });

    expect([response.status, codeOf(response)]).toEqual([400, "BAD_REQUEST"]);
    expect(await eventsFrom(ip)).toHaveLength(0);
  });

  it("accepts a body of exactly 8 KB", async () => {
    const ip = newAddress();

    const response = await sendText(reportOfBytes(MAX_BYTES), { ip, type: LEGACY_TYPE });

    expect(response.status).toBe(204);
    expect(await eventsFrom(ip)).toHaveLength(1);
  });

  it.each([MODERN_TYPE, LEGACY_TYPE, "application/json"])(
    "answers 413 for one byte more, sent as %s",
    async (type) => {
      const ip = newAddress();

      const response = await sendText(reportOfBytes(MAX_BYTES + 1), { ip, type });

      expect([response.status, codeOf(response)]).toEqual([413, "PAYLOAD_TOO_LARGE"]);
      expect(await eventsFrom(ip)).toHaveLength(0);
    },
  );

  it.each([`${REPORTS}/`, "/api/v1/CSP-Reports", `${REPORTS}?a=1`, `${REPORTS}/?a=1`])(
    "holds the 8 KB limit when the address is written as %s",
    async (path) => {
      const ip = newAddress();

      const response = await sendText(reportOfBytes(MAX_BYTES + 1), {
        ip,
        path,
        type: "application/json",
      });

      expect(response.status).toBe(413);
      expect(await eventsFrom(ip)).toHaveLength(0);
    },
  );

  it("still accepts an ordinary body over 8 KB on another route", async () => {
    const response = await server
      .http()
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", newAddress())
      .send({ login: "nobody.here", password: "x".repeat(100), filler: "f".repeat(20_000) });

    expect(response.status).not.toBe(413);
  });

  it("refuses a report without an origin, and records no report", async () => {
    const ip = newAddress();

    const response = await server
      .rawHttp()
      .post(REPORTS)
      .set("X-Forwarded-For", ip)
      .set("Content-Type", MODERN_TYPE)
      .send(JSON.stringify([modern()]));

    expect([response.status, codeOf(response)]).toEqual([403, "FORBIDDEN"]);
    expect(await eventsFrom(ip)).toHaveLength(0);
  });

  it("refuses a report from another site", async () => {
    const ip = newAddress();

    const response = await server
      .rawHttp()
      .post(REPORTS)
      .set("Origin", "https://evil.example")
      .set("X-Forwarded-For", ip)
      .set("Content-Type", MODERN_TYPE)
      .send(JSON.stringify([modern()]));

    expect(response.status).toBe(403);
    expect(await eventsFrom(ip)).toHaveLength(0);
  });

  it("has no other method: GET answers 404", async () => {
    const response = await server.http().get(REPORTS).set("X-Forwarded-For", newAddress());

    expect([response.status, codeOf(response)]).toEqual([404, "NOT_FOUND"]);
  });
});

describe("POST /csp-reports: sixty a minute for each address (document 09 §4)", () => {
  it("stores sixty reports from one address and refuses the next with 429", async () => {
    const ip = newAddress();
    for (let sent = 0; sent < LIMIT; sent += 1) {
      expect((await send([modern()], { ip })).status).toBe(204);
    }

    const refused = await send([modern()], { ip });

    expect([refused.status, codeOf(refused)]).toEqual([429, "RATE_LIMITED"]);
    expect(await eventsFrom(ip)).toHaveLength(LIMIT);
  });

  it("does not refuse another address while one is over its limit", async () => {
    const busy = newAddress();
    const other = newAddress();
    await Promise.all(Array.from({ length: LIMIT + 5 }, () => send([], { ip: busy })));
    expect((await send([], { ip: busy })).status).toBe(429);

    const response = await send([modern()], { ip: other });

    expect(response.status).toBe(204);
    expect(await eventsFrom(other)).toHaveLength(1);
  });

  it("counts a refused body too: sixty bad requests use the minute up", async () => {
    const ip = newAddress();
    const bad = await Promise.all(
      Array.from({ length: LIMIT }, () => send({ report: "not one" }, { ip })),
    );
    expect(new Set(bad.map((response) => response.status))).toEqual(new Set([422]));

    expect((await send([modern()], { ip })).status).toBe(429);
    expect(await eventsFrom(ip)).toHaveLength(0);
  });

  it("does not count a body the parser refused: those are turned away before the limit", async () => {
    const ip = newAddress();
    const broken = await Promise.all(
      Array.from({ length: LIMIT + 5 }, () => sendText('[{"type": ', { ip })),
    );
    expect(new Set(broken.map((response) => response.status))).toEqual(new Set([400]));

    expect((await send([modern()], { ip })).status).toBe(204);
    expect(await eventsFrom(ip)).toHaveLength(1);
  });

  it("stores exactly sixty of two hundred reports sent at once from one address", async () => {
    const ip = newAddress();

    const responses = await Promise.all(
      Array.from({ length: 200 }, () => send([modern()], { ip })),
    );

    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 204)).toHaveLength(LIMIT);
    expect(statuses.filter((status) => status === 429)).toHaveLength(200 - LIMIT);
    expect(await eventsFrom(ip)).toHaveLength(LIMIT);
  });

  it("does not count reports against a signed-in user's other requests", async () => {
    const user = await createUser({ passwordHash: await hasher.hash(PASSWORD) });
    const ip = newAddress();
    await Promise.all(Array.from({ length: LIMIT + 1 }, () => send([], { ip })));

    const response = await signIn(server, { login: user.login, password: PASSWORD, ip });

    expect(response.status).toBe(200);
  });
});
