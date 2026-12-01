import { randomUUID } from "node:crypto";

import pg from "pg";
import { afterAll, expect } from "vitest";

import { sessionOptions } from "../../src/platform/db/session-settings.js";

// The two connections a schema test uses: `app` is the role the API runs as, `migrator` is the
// schema owner. Every assertion about what the application may or may not do goes through `app`.

const required = (name: string): string => {
  const value = process.env[name];
  if (value === undefined) {
    throw new Error(
      `${name} is not set: the integration tests must run through vitest's global setup.`,
    );
  }
  return value;
};

// `int8` (bigint) columns arrive as text by default; the tests compare them as bigint.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => BigInt(value));

export const app = new pg.Pool({
  connectionString: required("BT_TEST_APP_URL"),
  options: sessionOptions(),
  max: 3,
});

export const migrator = new pg.Pool({
  connectionString: required("BT_TEST_MIGRATOR_URL"),
  options: sessionOptions(),
  max: 2,
});

afterAll(async () => {
  await Promise.all([app.end(), migrator.end()]);
});

/** A fresh ID. Tests never share rows, so they can run in any order and in parallel files. */
export const newId = (): string => randomUUID();

type Expected = {
  /** PostgreSQL's five-character error code, for example 23505 for a unique violation. */
  readonly code: string;
  /** The constraint that must have refused the statement. */
  readonly constraint?: string;
};

/**
 * Asserts that a statement is refused by the database with this error and this constraint.
 * A test that only checked "it failed" would pass when the statement failed for another reason.
 */
export const expectRefused = async (
  statement: Promise<unknown>,
  expected: Expected,
): Promise<void> => {
  await expect(statement).rejects.toMatchObject(expected);
};

/** Inserts a user and returns its ID. Most tables refer to a user. */
export const insertUser = async (
  overrides: { role?: "owner" | "staff"; login?: string } = {},
): Promise<string> => {
  const id = newId();
  await app.query(
    `insert into users (id, name, login, password_hash, role) values ($1, $2, $3, $4, $5)`,
    [id, "Test User", overrides.login ?? `user-${id}`, "argon2id$test", overrides.role ?? "staff"],
  );
  return id;
};
