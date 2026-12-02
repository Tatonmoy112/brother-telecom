import type pg from "pg";
import type { Response } from "supertest";
import { describe, expect, it } from "vitest";

import { POOL } from "../../src/platform/db/db.module.js";
import { startApp } from "../support/app.js";
import { migrator } from "../support/database.js";

// The two health endpoints of this part (document 07 §2.11, document 11 §7). They answer with one
// word and nothing else: an outsider learns neither the version nor what is wrong.

const server = await startApp();

const journal = async (): Promise<{ count: number; latest: bigint }> => {
  const result = await migrator.query<{ count: number; latest: bigint }>(
    "select count(*)::int as count, max(created_at) as latest from __drizzle_migrations",
  );
  const row = result.rows[0];
  if (row === undefined) {
    throw new Error("the migration journal could not be read");
  }
  return row;
};

const expectOneWord = (response: Response, status: number, word: string): void => {
  expect(response.status).toBe(status);
  expect(response.text).toBe(word);
  expect(response.headers["content-type"]).toMatch(/^text\/plain/);
};

describe("GET /api/health/live", () => {
  it("answers ok", async () => {
    expectOneWord(await server.http().get("/api/health/live"), 200, "ok");
  });

  it("is not under /api/v1", async () => {
    expect((await server.http().get("/api/v1/health/live")).status).toBe(404);
  });

  it("reveals no version, commit or software name", async () => {
    const response = await server.http().get("/api/health/live");
    const sent = `${response.text} ${JSON.stringify(response.headers)}`;

    expect(sent).not.toContain("test-release");
    expect(sent.toLowerCase()).not.toContain("express");
    expect(sent.toLowerCase()).not.toContain("nest");
  });

  it("answers only to GET", async () => {
    expect((await server.http().post("/api/health/live")).status).toBe(404);
  });
});

describe("GET /api/health/ready", () => {
  it("answers ok when the database answers and holds exactly the shipped migrations", async () => {
    expectOneWord(await server.http().get("/api/health/ready"), 200, "ok");
  });

  it("ships with the migrations the test database was built from", async () => {
    // Guards the comparison itself: the journal file in the code and the table in the database.
    const applied = await journal();

    expect(applied.count).toBeGreaterThanOrEqual(6);
    expect(applied.latest).toBeTypeOf("bigint");
  });

  it("answers unavailable when the database is one migration behind the code", async () => {
    const applied = await journal();
    const ahead = await startApp({
      shippedMigrations: { count: applied.count + 1, latest: applied.latest + 1000n },
    });

    expectOneWord(await ahead.http().get("/api/health/ready"), 503, "unavailable");
    expectOneWord(await ahead.http().get("/api/health/live"), 200, "ok");
  });

  it("answers unavailable when the database is ahead of the code (an old image after a release)", async () => {
    const applied = await journal();
    const behind = await startApp({
      shippedMigrations: { count: applied.count - 1, latest: applied.latest - 1000n },
    });

    expectOneWord(await behind.http().get("/api/health/ready"), 503, "unavailable");
  });

  it("answers unavailable when the count matches but the latest migration does not", async () => {
    const applied = await journal();
    const other = await startApp({
      shippedMigrations: { count: applied.count, latest: applied.latest + 1n },
    });

    expectOneWord(await other.http().get("/api/health/ready"), 503, "unavailable");
  });

  it("answers unavailable, and live stays ok, when the database cannot be reached", async () => {
    const cut = await startApp({
      env: { DATABASE_URL: "postgres://bt_app:invented@127.0.0.1:1/brother_telecom" },
    });

    const response = await cut.http().get("/api/health/ready");

    expectOneWord(response, 503, "unavailable");
    expect(JSON.stringify(response.headers)).not.toContain("127.0.0.1");
    expectOneWord(await cut.http().get("/api/health/live"), 200, "ok");
    // What was wrong is in the log, for the operator, without the address or the password.
    const warnings = cut.logs().filter((line) => line["msg"] === "not ready");
    expect(warnings.length).toBeGreaterThan(0);
    expect(cut.logText()).not.toContain("invented");
  });

  it("answers unavailable within about two seconds when the database does not answer in time", async () => {
    // One connection, kept busy by a slow statement: the readiness query has to wait for it.
    const busy = await startApp({ env: { DATABASE_POOL_MAX: "1" } });
    const slow = busy.app.get<pg.Pool>(POOL).query("select pg_sleep(3)");

    const started = performance.now();
    const response = await busy.http().get("/api/health/ready");
    const took = performance.now() - started;

    expectOneWord(response, 503, "unavailable");
    expect(took).toBeGreaterThanOrEqual(1800);
    expect(took).toBeLessThan(2900);
    expect(busy.logs().find((line) => line["msg"] === "not ready")).toMatchObject({
      reason: "timeout",
    });

    await slow;
    expectOneWord(await busy.http().get("/api/health/ready"), 200, "ok");
  });

  it("stays correct when many monitors ask at once", async () => {
    const responses = await Promise.all(
      Array.from({ length: 40 }, () => server.http().get("/api/health/ready")),
    );

    expect(new Set(responses.map((each) => each.text))).toEqual(new Set(["ok"]));
  });

  it("gives the same two answers whatever the caller sends", async () => {
    const response = await server
      .http()
      .get("/api/health/ready?verbose=1&detail=true")
      .set("Accept", "application/json");

    expectOneWord(response, 200, "ok");
  });
});
