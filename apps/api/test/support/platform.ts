import { sql } from "drizzle-orm";
import type pg from "pg";
import { afterAll } from "vitest";

import type { Tx } from "../../src/platform/db/database.js";
import { createPool } from "../../src/platform/db/pool.js";
import type { PoolSettings } from "../../src/platform/db/pool.js";

// Helpers for the tests of the platform's own database access. Unlike the schema tests, these go
// through the pool the application itself builds, so what they prove holds for the running API.

const appUrl = (): string => {
  const value = process.env["BT_TEST_APP_URL"];
  if (value === undefined) {
    throw new Error(
      "BT_TEST_APP_URL is not set: the integration tests must run through vitest's global setup.",
    );
  }
  return value;
};

const opened: pg.Pool[] = [];

/** A pool built exactly as the API builds its own, as the application role. Closed after the file. */
export const openPool = (
  overrides: Partial<PoolSettings> = {},
  onIdleError?: (error: Error) => void,
): pg.Pool => {
  const pool = createPool(
    { connectionString: appUrl(), max: 3, applicationName: "bt-test", ...overrides },
    onIdleError,
  );
  opened.push(pool);
  return pool;
};

afterAll(async () => {
  await Promise.all(opened.map((pool) => pool.end()));
});

/** The value of a session setting as this transaction sees it. */
export const setting = async (tx: Tx, name: string): Promise<string> => {
  const result = await tx.execute<{ value: string }>(sql`select current_setting(${name}) as value`);
  return result.rows[0]?.value ?? "";
};

/** Changes a setting for this transaction only, as `SET LOCAL` does. */
export const setLocal = async (tx: Tx, name: string, value: string): Promise<void> => {
  await tx.execute(sql`select set_config(${name}, ${value}, true)`);
};

/** The server process behind this transaction's connection. */
export const backendPid = async (tx: Tx): Promise<number> => {
  const result = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
  const pid = result.rows[0]?.pid;
  if (pid === undefined) {
    throw new Error("the server did not report a process");
  }
  return pid;
};

/** A point two pieces of concurrent work can wait at and pass by hand. */
export type Gate = { readonly opened: Promise<void>; readonly open: () => void };

export const gate = (): Gate => {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    opened,
    open: () => {
      open();
    },
  };
};

export const pause = async (ms: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};
