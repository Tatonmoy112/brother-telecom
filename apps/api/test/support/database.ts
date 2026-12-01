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
// Test files run in separate processes at the same time, so the suffix carries a part of its own.
const processPart = randomUUID().slice(0, 4);
/** A short unique suffix, so names and codes never collide between tests. */
export const unique = (): string =>
  `${Date.now().toString(36)}${processPart}${(counter++).toString(36)}`;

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

export const insertPurchase = async (
  supplier: string,
  createdBy: string,
  total = 9_500_000,
): Promise<string> => {
  const id = newId();
  await app.query(
    `insert into purchases (id, purchase_no, supplier_id, purchased_on, bill_no, subtotal_minor, total_minor, created_by)
     values ($1, $2, $3, '2026-11-20', $4, $5, $5, $6)`,
    [id, `PUR-${unique()}`, supplier, `BILL-${unique()}`, total, createdBy],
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

// ---- Builders for the tables of Part 3c: sales, returns and payments. ---------------------------

/** A pool or one connection of it: the builders below work inside a transaction or outside one. */
export type Db = pg.Pool | pg.PoolClient;

export type Row = Readonly<Record<string, unknown>>;

/** Inserts one row given as column names and values. The names come from the tests, never from input. */
export const insertRow = async (table: string, row: Row, db: Db = app): Promise<void> => {
  const columns = Object.keys(row);
  const places = columns.map((_, index) => `$${String(index + 1)}`);
  await db.query(
    `insert into ${table} (${columns.join(", ")}) values (${places.join(", ")})`,
    Object.values(row),
  );
};

/**
 * Runs the work in one transaction and commits it. The deferred payment checks fire at the commit,
 * so a refusal by one of them is thrown from here.
 */
export const inTransaction = async <T>(work: (tx: pg.PoolClient) => Promise<T>): Promise<T> => {
  const tx = await app.connect();
  try {
    await tx.query("begin");
    const result = await work(tx);
    await tx.query("commit");
    return result;
  } catch (error) {
    await tx.query("rollback");
    throw error;
  } finally {
    tx.release();
  }
};

export const insertCustomer = async (createdBy: string): Promise<string> => {
  const id = newId();
  await insertRow("customers", {
    id,
    code: `CUS-${unique()}`,
    name: "Test Customer",
    phone: newMobile(),
    address: "Dhaka",
    created_by: createdBy,
  });
  return id;
};

export type Shop = {
  readonly user: string;
  readonly supplier: string;
  readonly variant: string;
  readonly purchase: string;
  readonly customer: string;
  /** Phones in stock, each bought at the same cost. */
  readonly devices: readonly string[];
};

/** One more phone in stock on the shop's purchase. */
const insertDevice = async (
  shop: Omit<Shop, "devices" | "customer">,
  cost: number,
): Promise<string> => {
  const id = newId();
  await insertRow("devices", {
    id,
    code: `DEV-${unique()}`,
    variant_id: shop.variant,
    source: "purchase",
    supplier_id: shop.supplier,
    purchase_id: shop.purchase,
    cost_minor: cost,
    target_price_minor: cost + 20,
    acquired_on: "2026-11-20",
    status: "in_stock",
    last_event_on: "2026-11-20",
    created_by: shop.user,
  });
  return id;
};

/** Everything a sale needs: an Owner, a customer, and phones bought from one supplier on one purchase. */
export const insertShop = async (deviceCount = 1, cost = 80): Promise<Shop> => {
  const user = await insertUser({ role: "owner" });
  const supplier = await insertSupplier(user);
  const variant = await insertVariant(user);
  // A purchase total must be above zero, also for a shop that needs no phone.
  const purchase = await insertPurchase(supplier, user, Math.max(deviceCount, 1) * cost);
  const customer = await insertCustomer(user);
  const base = { user, supplier, variant, purchase };
  const devices: string[] = [];
  for (let index = 0; index < deviceCount; index += 1) {
    devices.push(await insertDevice(base, cost));
  }
  return { ...base, customer, devices };
};

export type SaleLineInput = {
  readonly device: string;
  readonly price: number;
  readonly discount?: number;
  readonly cost?: number;
};

export type InsertedLine = {
  readonly id: string;
  readonly device: string;
  readonly amount: number;
};

export type InsertedSale = {
  readonly id: string;
  readonly customer: string;
  readonly total: number;
  readonly lines: readonly InsertedLine[];
};

/** One sale line with its snapshots. `row` replaces any column, for the tests of what is refused. */
export const insertSaleLine = async (
  input: SaleLineInput & { readonly sale: string; readonly lineNo: number; readonly row?: Row },
  db: Db = app,
): Promise<InsertedLine> => {
  const id = newId();
  const discount = input.discount ?? 0;
  await insertRow(
    "sale_lines",
    {
      id,
      sale_id: input.sale,
      line_no: input.lineNo,
      device_id: input.device,
      price_minor: input.price,
      discount_minor: discount,
      cost_minor: input.cost ?? 80,
      target_price_minor: 100,
      description: "Test Phone 256 GB Black",
      imei1: newImei(),
      warranty_text: "",
      ...input.row,
    },
    db,
  );
  return { id, device: input.device, amount: input.price - discount };
};

// Every test process has its own invoice prefix, so the numbers of two files never meet.
const invoicePrefix = `T${randomUUID().slice(0, 6).toUpperCase()}`;
let invoiceSeq = 0;

export const SOLD_ON = "2026-11-25";
export const RETURNED_ON = "2026-11-26";

export type SaleInput = {
  readonly user: string;
  readonly customer: string;
  readonly lines: readonly SaleLineInput[];
  /** Replaces any header column, for exchange sales, outage sales and the tests of what is refused. */
  readonly header?: Row;
};

/** A completed sale with its lines, in the order the sale command writes them. No payment. */
export const insertSale = async (input: SaleInput, db: Db = app): Promise<InsertedSale> => {
  const id = newId();
  invoiceSeq += 1;
  const subtotal = input.lines.reduce((sum, line) => sum + line.price, 0);
  const discount = input.lines.reduce((sum, line) => sum + (line.discount ?? 0), 0);
  await insertRow(
    "sales",
    {
      id,
      invoice_prefix: invoicePrefix,
      invoice_seq: invoiceSeq,
      invoice_no: `${invoicePrefix}-${String(invoiceSeq).padStart(5, "0")}`,
      sold_on: SOLD_ON,
      sold_by: input.user,
      customer_id: input.customer,
      customer_name: "Test Customer",
      customer_phone: "01700000000",
      customer_address: "Dhaka",
      business_snapshot: "{}",
      subtotal_minor: subtotal,
      discount_minor: discount,
      total_minor: subtotal - discount,
      status: "completed",
      created_by: input.user,
      ...input.header,
    },
    db,
  );
  const lines: InsertedLine[] = [];
  for (const [index, line] of input.lines.entries()) {
    lines.push(await insertSaleLine({ ...line, sale: id, lineNo: index + 1 }, db));
  }
  return { id, customer: input.customer, total: subtotal - discount, lines };
};

export type ReturnInput = {
  readonly sale: string;
  readonly line: InsertedLine;
  readonly value: number;
  readonly user: string;
  readonly row?: Row;
};

/** A customer return of one sale line. It does not close the line: the caller does, as the command does. */
export const insertReturn = async (input: ReturnInput, db: Db = app): Promise<string> => {
  const id = newId();
  await insertRow(
    "customer_returns",
    {
      id,
      return_no: `RET-${unique()}`,
      sale_id: input.sale,
      sale_line_id: input.line.id,
      device_id: input.line.device,
      returned_on: RETURNED_ON,
      verified_imei_slot: 1,
      value_minor: input.value,
      settlement: "refund",
      condition: "good",
      restocked: false,
      line_amount_minor: input.line.amount,
      reason: "Changed mind",
      created_by: input.user,
      ...input.row,
    },
    db,
  );
  return id;
};

/** Every kind of payment with the direction the money moves (document 06 §4.8). */
export const PAYMENT_DIRECTIONS = {
  sale_receipt: "in",
  customer_refund: "out",
  customer_refund_reversal: "in",
  purchase_payment: "out",
  purchase_payment_reversal: "in",
  supplier_refund: "in",
  supplier_refund_reversal: "out",
} as const;

export type PaymentKind = keyof typeof PAYMENT_DIRECTIONS;

export type PaymentInput = {
  readonly kind: PaymentKind;
  readonly amount: number;
  readonly user: string;
  /** `{ customer_id }` or `{ supplier_id }`. */
  readonly party: Row;
  /** The one document the payment is for, as its allocation column: `{ sale_id }`, `{ purchase_id }`, … */
  readonly target: Row;
  readonly paidOn?: string;
};

/** A payment and its one allocation, written together as `Payments.record` writes them. */
export const recordPayment = async (input: PaymentInput, db?: Db): Promise<string> => {
  if (db === undefined) {
    return inTransaction((tx) => recordPayment(input, tx));
  }
  const id = newId();
  await insertRow(
    "payments",
    {
      id,
      payment_no: `PAY-${unique()}`,
      paid_on: input.paidOn ?? SOLD_ON,
      direction: PAYMENT_DIRECTIONS[input.kind],
      kind: input.kind,
      amount_minor: input.amount,
      created_by: input.user,
      ...input.party,
    },
    db,
  );
  await insertRow(
    "payment_allocations",
    {
      id: newId(),
      payment_id: id,
      payment_kind: input.kind,
      amount_minor: input.amount,
      ...input.target,
    },
    db,
  );
  return id;
};
