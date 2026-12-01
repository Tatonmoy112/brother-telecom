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

// ---- Builders for the tables of Part 3b. Each returns the ID of the row it made. -----------------

let counter = 0;
/** A short unique suffix, so names and codes never collide between tests. */
export const unique = (): string => `${Date.now().toString(36)}${(counter++).toString(36)}`;

/** A valid Bangladesh mobile number that no other test uses. */
export const newMobile = (): string =>
  `017${String(Math.floor(Math.random() * 100_000_000)).padStart(8, "0")}`;

/** A 15-digit string that no other test uses. The database checks the shape, not the check digit. */
export const newImei = (): string =>
  `35${String(Math.floor(Math.random() * 10_000_000_000_000)).padStart(13, "0")}`;

export const insertSupplier = async (createdBy: string): Promise<string> => {
  const id = newId();
  await app.query(
    `insert into suppliers (id, code, name, phone, address, created_by)
     values ($1, $2, $3, $4, 'Dhaka', $5)`,
    [id, `SUP-${unique()}`, `Supplier ${unique()}`, newMobile(), createdBy],
  );
  return id;
};

export const insertVariant = async (createdBy: string): Promise<string> => {
  const [brand, model, variant] = [newId(), newId(), newId()];
  await app.query(`insert into brands (id, name, created_by) values ($1, $2, $3)`, [
    brand,
    `Brand ${unique()}`,
    createdBy,
  ]);
  await app.query(`insert into models (id, brand_id, name, created_by) values ($1, $2, $3, $4)`, [
    model,
    brand,
    `Model ${unique()}`,
    createdBy,
  ]);
  await app.query(
    `insert into variants (id, model_id, storage, ram, color, created_by)
     values ($1, $2, '256 GB', '8 GB', 'Black', $3)`,
    [variant, model, createdBy],
  );
  return variant;
};

export const insertPurchase = async (supplier: string, createdBy: string): Promise<string> => {
  const id = newId();
  await app.query(
    `insert into purchases (id, purchase_no, supplier_id, purchased_on, bill_no, subtotal_minor, total_minor, created_by)
     values ($1, $2, $3, '2026-11-20', $4, 9500000, 9500000, $5)`,
    [id, `PUR-${unique()}`, supplier, `BILL-${unique()}`, createdBy],
  );
  return id;
};

export type PurchasedDevice = {
  readonly user: string;
  readonly supplier: string;
  readonly variant: string;
  readonly purchase: string;
  readonly device: string;
};

/** A purchased phone in stock, with everything it depends on. */
export const insertPurchasedDevice = async (): Promise<PurchasedDevice> => {
  const user = await insertUser({ role: "owner" });
  const supplier = await insertSupplier(user);
  const variant = await insertVariant(user);
  const purchase = await insertPurchase(supplier, user);
  const device = newId();
  await app.query(
    `insert into devices (id, code, variant_id, source, supplier_id, purchase_id, cost_minor,
                          target_price_minor, acquired_on, status, last_event_on, created_by)
     values ($1, $2, $3, 'purchase', $4, $5, 9500000, 11000000, '2026-11-20', 'in_stock', '2026-11-20', $6)`,
    [device, `DEV-${unique()}`, variant, supplier, purchase, user],
  );
  return { user, supplier, variant, purchase, device };
};
