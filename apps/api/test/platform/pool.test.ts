import { describe, expect, it } from "vitest";

import { classifyDatabaseError } from "../../src/platform/errors/database-error.js";
import { toProblem } from "../../src/platform/errors/to-problem.js";
import { openPool, pause } from "../support/platform.js";

// TC-DB-13: what document 06 §7.1 promises about every connection, read back through the pool the
// application builds for itself.

const pool = openPool();

const show = async (name: string): Promise<string> => {
  const result = await pool.query<{ value: string }>("select current_setting($1) as value", [name]);
  return result.rows[0]?.value ?? "";
};

describe("the application's connection pool", () => {
  it.each([
    ["lock_timeout", "5s"],
    ["statement_timeout", "15s"],
    ["idle_in_transaction_session_timeout", "15s"],
    ["transaction_timeout", "1min"],
    ["TimeZone", "UTC"],
    ["synchronous_commit", "on"],
    ["default_transaction_isolation", "read committed"],
  ])("opens every connection with %s = %s", async (name, value) => {
    expect(await show(name)).toBe(value);
  });

  it("carries the settings on each of its connections, not only the first", async () => {
    const clients = await Promise.all([pool.connect(), pool.connect(), pool.connect()]);
    try {
      const values = await Promise.all(
        clients.map((client) =>
          client.query<{ pid: number; value: string }>(
            "select pg_backend_pid() as pid, current_setting('lock_timeout') as value",
          ),
        ),
      );

      expect(new Set(values.map((result) => result.rows[0]?.pid)).size).toBe(3);
      expect(values.map((result) => result.rows[0]?.value)).toEqual(["5s", "5s", "5s"]);
    } finally {
      for (const client of clients) {
        client.release();
      }
    }
  });

  it("names itself to the server, so its connections can be told apart", async () => {
    expect(await show("application_name")).toBe("bt-test");
  });

  it("connects as the application role", async () => {
    const result = await pool.query<{ role: string }>("select current_user as role");
    expect(result.rows[0]?.role).toBe("bt_app");
  });

  it("is built with the limits of document 06 §7.1", () => {
    const built = openPool({ max: 10 });

    expect(built.options.max).toBe(10);
    expect(built.options.connectionTimeoutMillis).toBe(5000);
    expect(built.options.keepAlive).toBe(true);
    expect(built.options.maxLifetimeSeconds).toBe(1800);
  });

  describe("how values arrive", () => {
    it("reads money as bigint, exactly, beyond what a number can hold", async () => {
      const result = await pool.query<{ small: bigint; large: bigint; total: bigint }>(
        `select 110000::int8 as small,
                9007199254740993::int8 as large,
                (select sum(v)::int8 from (values (1::int8), (2::int8)) as t (v)) as total`,
      );

      expect(result.rows[0]).toEqual({ small: 110000n, large: 9007199254740993n, total: 3n });
    });

    it("reads a business date as the text it is, never as an instant in some time zone", async () => {
      const result = await pool.query<{ day: string }>("select '2026-11-30'::date as day");
      expect(result.rows[0]?.day).toBe("2026-11-30");
    });

    it("reads a timestamp as an instant", async () => {
      const result = await pool.query<{ at: Date }>(
        "select '2026-11-30 18:00:00+00'::timestamptz as at",
      );
      expect(result.rows[0]?.at.toISOString()).toBe("2026-11-30T18:00:00.000Z");
    });
  });

  describe("when things go wrong", () => {
    it("answers 503 when no connection comes free in time, instead of waiting for ever", async () => {
      const small = openPool({ max: 1, connectionTimeoutMs: 200 });
      const held = await small.connect();
      try {
        const started = performance.now();
        const failure = await small.connect().catch((error: unknown) => error);
        const waited = performance.now() - started;

        expect(classifyDatabaseError(failure)?.kind).toBe("pool_timeout");
        expect(toProblem(failure, "req").problem.status).toBe(503);
        expect(waited).toBeGreaterThanOrEqual(150);
        expect(waited).toBeLessThan(2000);
      } finally {
        held.release();
      }
    });

    it("survives the server ending an idle connection, and opens a new one", async () => {
      const reported: Error[] = [];
      const victim = openPool({ max: 1 }, (error) => reported.push(error));
      const before = await victim.query<{ pid: number }>("select pg_backend_pid() as pid");
      const pid = before.rows[0]?.pid;

      // A session of the same role may end another: this is the server going away under the pool.
      await pool.query("select pg_terminate_backend($1)", [pid]);
      await pause(300);

      const after = await victim.query<{ pid: number }>("select pg_backend_pid() as pid");

      expect(after.rows[0]?.pid).not.toBe(pid);
      expect(reported).toHaveLength(1);
      expect(classifyDatabaseError(reported[0])?.kind).toBe("connection_lost");
    });

    it("fails with a classified error when the server cannot be reached at all", async () => {
      const nowhere = openPool({
        connectionString: "postgres://bt_app:invented@127.0.0.1:1/brother_telecom",
        connectionTimeoutMs: 1000,
      });

      const failure = await nowhere.query("select 1").catch((error: unknown) => error);

      expect(["connection_lost", "pool_timeout"]).toContain(classifyDatabaseError(failure)?.kind);
      expect(toProblem(failure, "req").problem.status).toBe(503);
    });
  });
});
