import { Controller, Delete, Get, Patch, Post, Put } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { Public } from "../../src/platform/access/route-access.decorators.js";
import { startApp, TEST_ORIGIN } from "../support/app.js";
import { app as database } from "../support/database.js";
import { newAddress } from "../support/iam.js";

// Document 09 §4 (SEC-20, TC-AUTH-12): every request that can change something must come from the
// application's own origin. The session cookie is SameSite=Strict; this is the second line.

let ran = 0;

@Controller("origin")
@Public()
class OriginController {
  @Get("read")
  read(): { ok: true } {
    return { ok: true };
  }

  @Post("write")
  @Put("write")
  @Patch("write")
  @Delete("write")
  write(): { ok: true } {
    ran += 1;
    return { ok: true };
  }
}

const server = await startApp({ controllers: [OriginController] });

describe("the origin check", () => {
  it("lets a write from the application's own origin through", async () => {
    const response = await server.rawHttp().post("/api/v1/origin/write").set("Origin", TEST_ORIGIN);

    expect(response.status).toBe(201);
  });

  it("needs no origin for a read", async () => {
    expect((await server.rawHttp().get("/api/v1/origin/read")).status).toBe(200);
    expect((await server.rawHttp().get("/api/health/live")).status).toBe(200);
    expect((await server.rawHttp().head("/api/v1/origin/read")).status).toBe(200);
  });

  it.each([
    ["no Origin header", undefined],
    ["another site", "https://evil.example"],
    ["the same host over another scheme", TEST_ORIGIN.replace("http://", "https://")],
    ["the same host on another port", "http://localhost:3001"],
    ["the origin with a path", `${TEST_ORIGIN}/`],
    ["the origin in other letter case", TEST_ORIGIN.toUpperCase()],
    ["a site that only starts like ours", `${TEST_ORIGIN}.evil.example`],
    ["the word null", "null"],
    ["an empty value", ""],
  ])("refuses a write with %s, and nothing runs", async (_name, origin) => {
    const before = ran;
    const request = server.rawHttp().post("/api/v1/origin/write");

    const response = await (origin === undefined ? request : request.set("Origin", origin));

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: "FORBIDDEN", status: 403 });
    expect(response.headers["content-type"]).toMatch(/^application\/problem\+json/);
    expect(ran).toBe(before);
  });

  it.each(["put", "patch", "delete"] as const)("checks %s as it checks post", async (method) => {
    const refused = await server
      .rawHttp()
      [method]("/api/v1/origin/write")
      .set("Origin", "https://evil.example");

    expect(refused.status).toBe(403);
  });

  it("checks sign-in itself", async () => {
    const response = await server
      .rawHttp()
      .post("/api/v1/auth/login")
      .set("Origin", "https://evil.example")
      .send({ login: "someone", password: "x" });

    expect(response.status).toBe(403);
  });

  it("checks before the body is read, so a foreign site learns nothing from a broken body", async () => {
    const response = await server
      .rawHttp()
      .post("/api/v1/origin/write")
      .set("Origin", "https://evil.example")
      .set("Content-Type", "application/json")
      .send('{"broken": ');

    expect(response.status).toBe(403);
  });

  it("records the refusal as a security event, with the route and no body", async () => {
    const ip = newAddress();

    await server
      .rawHttp()
      .post("/api/v1/origin/write?token=secret-query-value")
      .set("Origin", "https://evil.example")
      .set("X-Forwarded-For", ip)
      .send({ password: "secret-body-value" });

    // Written just after the answer is sent: looked for until it is there, however busy the machine.
    const readEvents = () =>
      database.query<{ kind: string; detail: unknown }>(
        "select kind, detail from security_events where ip = $1::inet",
        [ip],
      );
    let events = await readEvents();
    for (let waited = 0; events.rows.length === 0 && waited < 50; waited += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      events = await readEvents();
    }
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]?.kind).toBe("forbidden");
    expect(JSON.stringify(events.rows[0])).not.toContain("secret");
    expect(JSON.stringify(events.rows[0])).not.toContain("evil.example");
  });
});
