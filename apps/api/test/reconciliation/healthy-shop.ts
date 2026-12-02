import { randomUUID } from "node:crypto";

import { eventTypeFor, nextDeviceStatus } from "@bt/domain";
import type { DeviceStatus, DeviceTrigger } from "@bt/domain";
import type pg from "pg";

// A small shop with every kind of record the commands will write, built as complete rows in the
// order the commands write them: a purchase with its lines, phones, IMEIs, events and payment; a
// sale with its line, the phone's move and the receipt; and so on. The reconciliation checks are
// tested against it: it must pass them all, and then each check is shown a row made wrong on
// purpose.
//
// Amounts are small: a phone bought for 80 and sold for 100 is easy to follow.

type Db = pg.Pool | pg.PoolClient;
type Row = Readonly<Record<string, unknown>>;

const newId = (): string => randomUUID();
let serial = 0;
const next = (): string => String((serial += 1)).padStart(6, "0");

const insert = async (db: Db, table: string, row: Row): Promise<void> => {
  const columns = Object.keys(row);
  const places = columns.map((_, index) => `$${String(index + 1)}`);
  await db.query(
    `insert into ${table} (${columns.join(", ")}) values (${places.join(", ")})`,
    Object.values(row),
  );
};

const DAY = { bought: "2026-11-20", sold: "2026-11-25", returned: "2026-11-26" } as const;
const VOID = `voided_at = now(), voided_by = created_by, void_reason = 'Entered by mistake'`;

type People = {
  readonly owner: string;
  readonly staff: string;
  readonly supplier: string;
  readonly customer: string;
  readonly otherCustomer: string;
  readonly variant: string;
};

const insertPeople = async (db: Db): Promise<People> => {
  const people: People = {
    owner: newId(),
    staff: newId(),
    supplier: newId(),
    customer: newId(),
    otherCustomer: newId(),
    variant: newId(),
  };
  for (const [id, role] of [
    [people.owner, "owner"],
    [people.staff, "staff"],
  ] as const) {
    await insert(db, "users", {
      id,
      name: `Test ${role}`,
      login: `${role}-${id}`,
      password_hash: "argon2id$test",
      role,
    });
  }
  await insert(db, "suppliers", {
    id: people.supplier,
    code: `SUP-${next()}`,
    name: `Supplier ${people.supplier}`,
    phone: "01711000001",
    address: "Dhaka",
    created_by: people.owner,
  });
  for (const [index, id] of [people.customer, people.otherCustomer].entries()) {
    await insert(db, "customers", {
      id,
      code: `CUS-${next()}`,
      name: "Test Customer",
      phone: `0171200000${String(index)}`,
      address: "Dhaka",
      created_by: people.owner,
    });
  }
  const [brand, model] = [newId(), newId()];
  await insert(db, "brands", { id: brand, name: `Brand ${brand}`, created_by: people.owner });
  await insert(db, "models", {
    id: model,
    brand_id: brand,
    name: "Model One",
    created_by: people.owner,
  });
  await insert(db, "variants", {
    id: people.variant,
    model_id: model,
    storage: "256 GB",
    ram: "8 GB",
    color: "Black",
    created_by: people.owner,
  });
  return people;
};

// ---- Phones --------------------------------------------------------------------------------------

type Ref = { readonly type: string; readonly id: string };

let imeiSerial = 0;
const newImei = (): string => `35${String((imeiSerial += 1)).padStart(13, "0")}`;

type Source = { readonly purchase: string; readonly supplier: string } | { readonly batch: string };

/** A phone as it enters the shop: the device, its IMEI 1 and its first event. */
const insertPhone = async (
  db: Db,
  people: People,
  source: Source,
  cost: number,
): Promise<string> => {
  const id = newId();
  const isPurchase = "purchase" in source;
  await insert(db, "devices", {
    id,
    code: `DEV-${next()}`,
    variant_id: people.variant,
    source: isPurchase ? "purchase" : "opening_stock",
    supplier_id: isPurchase ? source.supplier : null,
    purchase_id: isPurchase ? source.purchase : null,
    opening_batch_id: isPurchase ? null : source.batch,
    cost_minor: cost,
    target_price_minor: cost + 20,
    acquired_on: DAY.bought,
    status: "in_stock",
    last_event_on: DAY.bought,
    version: 1,
    created_by: people.owner,
  });
  await insert(db, "device_imeis", { id: newId(), device_id: id, slot: 1, imei: newImei() });
  await insert(db, "device_events", {
    id: newId(),
    device_id: id,
    device_version: 1,
    event_on: DAY.bought,
    type: isPurchase ? "purchased" : "opening_stock",
    from_status: null,
    to_status: "in_stock",
    ref_type: isPurchase ? "purchase" : "import_batch",
    ref_id: isPurchase ? source.purchase : source.batch,
    created_by: people.owner,
  });
  return id;
};

/** Moves a phone as `Inventory.transition` does: the status, the version and the event together. */
const movePhone = async (
  db: Db,
  input: { device: string; trigger: DeviceTrigger; ref: Ref; on: string; by: string },
): Promise<void> => {
  const current = await db.query<{ status: DeviceStatus }>(
    "select status from devices where id = $1 for no key update",
    [input.device],
  );
  const from = current.rows[0]?.status;
  if (from === undefined) {
    throw new Error("the phone does not exist");
  }
  const to = nextDeviceStatus(from, input.trigger);
  const updated = await db.query<{ version: number }>(
    "update devices set status = $2, last_event_on = $3, version = version + 1 where id = $1 returning version",
    [input.device, to, input.on],
  );
  await insert(db, "device_events", {
    id: newId(),
    device_id: input.device,
    device_version: updated.rows[0]?.version,
    event_on: input.on,
    type: eventTypeFor(input.trigger),
    from_status: from,
    to_status: to,
    ref_type: input.ref.type,
    ref_id: input.ref.id,
    created_by: input.by,
  });
};

// ---- Payments ------------------------------------------------------------------------------------

const DIRECTIONS = {
  sale_receipt: "in",
  customer_refund: "out",
  customer_refund_reversal: "in",
  purchase_payment: "out",
  purchase_payment_reversal: "in",
  supplier_refund: "in",
  supplier_refund_reversal: "out",
} as const;

type Payment = {
  readonly kind: keyof typeof DIRECTIONS;
  readonly amount: number;
  readonly party: Row;
  readonly target: Row;
  readonly by: string;
};

/** Runs the work in one transaction of its own when it was given the pool. */
const atomically = async <T>(db: Db, work: (tx: Db) => Promise<T>): Promise<T> => {
  if (!("totalCount" in db)) {
    return work(db);
  }
  const client = await db.connect();
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
};

/**
 * A payment and its one allocation, as `Payments.record` writes them: together, because the
 * database checks at commit that a payment has its allocation.
 */
const pay = (db: Db, payment: Payment): Promise<string> =>
  atomically(db, (tx) => payInside(tx, payment));

const payInside = async (db: Db, payment: Payment): Promise<string> => {
  const id = newId();
  await insert(db, "payments", {
    id,
    payment_no: `PAY-${next()}`,
    paid_on: DAY.sold,
    direction: DIRECTIONS[payment.kind],
    kind: payment.kind,
    amount_minor: payment.amount,
    created_by: payment.by,
    ...payment.party,
  });
  await insert(db, "payment_allocations", {
    id: newId(),
    payment_id: id,
    payment_kind: payment.kind,
    amount_minor: payment.amount,
    ...payment.target,
  });
  return id;
};

// ---- Purchasing ----------------------------------------------------------------------------------

type Purchase = { readonly id: string; readonly devices: readonly string[] };

/** A purchase of `count` phones at `cost` each, paid in Cash in full. */
const buy = async (db: Db, people: People, count: number, cost: number): Promise<Purchase> => {
  const id = newId();
  await insert(db, "purchases", {
    id,
    purchase_no: `PUR-${next()}`,
    supplier_id: people.supplier,
    purchased_on: DAY.bought,
    bill_no: `BILL-${next()}`,
    subtotal_minor: count * cost,
    total_minor: count * cost,
    created_by: people.owner,
  });
  const devices: string[] = [];
  for (let lineNo = 1; lineNo <= count; lineNo += 1) {
    const device = await insertPhone(db, people, { purchase: id, supplier: people.supplier }, cost);
    await insert(db, "purchase_lines", {
      id: newId(),
      purchase_id: id,
      line_no: lineNo,
      device_id: device,
      rate_minor: cost,
      target_price_minor: cost + 20,
    });
    devices.push(device);
  }
  await pay(db, {
    kind: "purchase_payment",
    amount: count * cost,
    party: { supplier_id: people.supplier },
    target: { purchase_id: id },
    by: people.owner,
  });
  return { id, devices };
};

const releaseImeis = async (db: Db, devices: readonly string[]): Promise<void> => {
  await db.query("update device_imeis set released_at = now() where device_id = any($1::uuid[])", [
    devices,
  ]);
};

const voidPurchase = async (
  db: Db,
  people: People,
  purchase: Purchase,
  total: number,
): Promise<void> => {
  await db.query(`update purchases set ${VOID} where id = $1`, [purchase.id]);
  for (const device of purchase.devices) {
    await movePhone(db, {
      device,
      trigger: "purchase_voided",
      ref: { type: "purchase", id: purchase.id },
      on: DAY.bought,
      by: people.owner,
    });
  }
  await releaseImeis(db, purchase.devices);
  await pay(db, {
    kind: "purchase_payment_reversal",
    amount: total,
    party: { supplier_id: people.supplier },
    target: { purchase_id: purchase.id },
    by: people.owner,
  });
};

/** One phone goes back to the supplier, who refunds `amount` of its cost. */
const returnToSupplier = async (
  db: Db,
  people: People,
  input: { purchase: string; device: string; amount: number; cost: number },
): Promise<string> => {
  const id = newId();
  await insert(db, "supplier_returns", {
    id,
    return_no: `SR-${next()}`,
    device_id: input.device,
    purchase_id: input.purchase,
    supplier_id: people.supplier,
    returned_on: DAY.sold,
    amount_minor: input.amount,
    cost_minor: input.cost,
    settlement: "refund",
    reason: "Dead on arrival",
    from_status: "in_stock",
    created_by: people.owner,
  });
  await movePhone(db, {
    device: input.device,
    trigger: "supplier_return",
    ref: { type: "supplier_return", id },
    on: DAY.sold,
    by: people.owner,
  });
  await pay(db, {
    kind: "supplier_refund",
    amount: input.amount,
    party: { supplier_id: people.supplier },
    target: { supplier_return_id: id },
    by: people.owner,
  });
  return id;
};

const voidSupplierReturn = async (
  db: Db,
  people: People,
  input: { id: string; device: string; amount: number },
): Promise<void> => {
  await db.query(`update supplier_returns set ${VOID} where id = $1`, [input.id]);
  await movePhone(db, {
    device: input.device,
    trigger: "supplier_return_voided_to_stock",
    ref: { type: "supplier_return", id: input.id },
    on: DAY.sold,
    by: people.owner,
  });
  await pay(db, {
    kind: "supplier_refund_reversal",
    amount: input.amount,
    party: { supplier_id: people.supplier },
    target: { supplier_return_id: input.id },
    by: people.owner,
  });
};

// ---- Opening stock -------------------------------------------------------------------------------

type Batch = { readonly id: string; readonly devices: readonly string[] };

const importOpeningStock = async (
  db: Db,
  people: People,
  count: number,
  cost: number,
): Promise<Batch> => {
  const id = newId();
  await insert(db, "import_batches", {
    id,
    batch_no: `IMP-${next()}`,
    opening_no: `OPN-${next()}`,
    kind: "opening_stock",
    file_name: "opening.xlsx",
    file_sha256: Buffer.from(randomUUID().replaceAll("-", "").repeat(2), "hex"),
    status: "imported",
    started_at: new Date(),
    completed_at: new Date(),
    row_count: count,
    success_count: count,
    error_count: 0,
    warning_count: 0,
    counted_on: DAY.bought,
    total_cost_minor: count * cost,
    created_by: people.owner,
  });
  const devices: string[] = [];
  for (let index = 0; index < count; index += 1) {
    devices.push(await insertPhone(db, people, { batch: id }, cost));
  }
  return { id, devices };
};

const voidOpeningStock = async (db: Db, people: People, batch: Batch): Promise<void> => {
  await db.query(`update import_batches set status = 'voided', ${VOID} where id = $1`, [batch.id]);
  for (const device of batch.devices) {
    await movePhone(db, {
      device,
      trigger: "opening_stock_voided",
      ref: { type: "import_batch", id: batch.id },
      on: DAY.bought,
      by: people.owner,
    });
  }
  await releaseImeis(db, batch.devices);
};

// ---- Sales ---------------------------------------------------------------------------------------

type Sale = {
  readonly id: string;
  readonly line: string;
  readonly device: string;
  readonly total: number;
  readonly customer: string;
};

type SaleInput = {
  readonly device: string;
  readonly price: number;
  readonly discount?: number;
  readonly seller?: string;
  readonly header?: Row;
};

type Counter = { prefix: string; next: number };
/** The invoice counter as the builder advances it; written to `document_counters` at the end. */
const counter: Counter = { prefix: "BT", next: 1001 };

/** A sale of one phone, with the Cash receipt for whatever exchange credit does not cover. */
const sell = async (db: Db, people: People, input: SaleInput): Promise<Sale> => {
  const id = newId();
  const line = newId();
  const discount = input.discount ?? 0;
  const total = input.price - discount;
  const sequence = counter.next;
  counter.next += 1;
  const phone = await db.query<{ cost: bigint; target: bigint; imei: string }>(
    `select d.cost_minor as cost, d.target_price_minor as target, i.imei
       from devices d join device_imeis i on i.device_id = d.id and i.slot = 1
      where d.id = $1`,
    [input.device],
  );
  const seller = input.seller ?? people.owner;
  await insert(db, "sales", {
    id,
    invoice_prefix: counter.prefix,
    invoice_seq: sequence,
    invoice_no: `${counter.prefix}-${String(sequence).padStart(5, "0")}`,
    sold_on: DAY.sold,
    sold_by: seller,
    customer_id: people.customer,
    customer_name: "Test Customer",
    customer_phone: "01712000000",
    customer_address: "Dhaka",
    business_snapshot: "{}",
    subtotal_minor: input.price,
    discount_minor: discount,
    total_minor: total,
    status: "completed",
    created_by: seller,
    ...input.header,
  });
  await insert(db, "sale_lines", {
    id: line,
    sale_id: id,
    line_no: 1,
    device_id: input.device,
    price_minor: input.price,
    discount_minor: discount,
    cost_minor: phone.rows[0]?.cost,
    target_price_minor: phone.rows[0]?.target,
    description: "Model One 256 GB Black",
    imei1: phone.rows[0]?.imei,
    warranty_text: "",
  });
  await movePhone(db, {
    device: input.device,
    trigger: "sale",
    ref: { type: "sale", id },
    on: DAY.sold,
    by: seller,
  });
  const credit = Number(input.header?.["exchange_credit_minor"] ?? 0);
  if (total > credit) {
    await pay(db, {
      kind: "sale_receipt",
      amount: total - credit,
      party: { customer_id: people.customer },
      target: { sale_id: id },
      by: seller,
    });
  }
  return { id, line, device: input.device, total, customer: people.customer };
};

const closeLine = async (db: Db, sale: Sale, reason: "returned" | "cancelled"): Promise<void> => {
  await db.query("update sale_lines set closed_at = now(), closed_reason = $2 where id = $1", [
    sale.line,
    reason,
  ]);
  await db.query("update sales set status = $2, version = version + 1 where id = $1", [
    sale.id,
    reason,
  ]);
};

const refund = (db: Db, people: People, amount: number, target: Row): Promise<string> =>
  pay(db, {
    kind: "customer_refund",
    amount,
    party: { customer_id: people.customer },
    target,
    by: people.owner,
  });

type ReturnInput = {
  readonly sale: Sale;
  readonly value: number;
  readonly settlement: "refund" | "exchange";
};

/** The return row, the closed line and the phone's move to quarantine. No money yet. */
const takeBack = async (db: Db, people: People, input: ReturnInput): Promise<string> => {
  const id = newId();
  await insert(db, "customer_returns", {
    id,
    return_no: `RET-${next()}`,
    sale_id: input.sale.id,
    sale_line_id: input.sale.line,
    device_id: input.sale.device,
    returned_on: DAY.returned,
    verified_imei_slot: 1,
    value_minor: input.value,
    settlement: input.settlement,
    condition: "faulty",
    restocked: false,
    line_amount_minor: input.sale.total,
    reason: "Changed mind",
    created_by: people.owner,
  });
  await closeLine(db, input.sale, "returned");
  await movePhone(db, {
    device: input.sale.device,
    trigger: "customer_return",
    ref: { type: "customer_return", id },
    on: DAY.returned,
    by: people.owner,
  });
  return id;
};

const returnForRefund = async (
  db: Db,
  people: People,
  sale: Sale,
  value: number,
): Promise<string> => {
  const id = await takeBack(db, people, { sale, value, settlement: "refund" });
  if (value > 0) {
    await refund(db, people, value, { customer_return_id: id });
  }
  return id;
};

type Exchange = {
  readonly returned: string;
  readonly replacement: Sale;
  readonly customerPays: number;
  readonly shopPays: number;
};

const exchange = async (
  db: Db,
  people: People,
  input: { sale: Sale; value: number; device: string; price: number },
): Promise<Exchange> => {
  const returned = await takeBack(db, people, { ...input, settlement: "exchange" });
  const credit = Math.min(input.value, input.price);
  const replacement = await sell(db, people, {
    device: input.device,
    price: input.price,
    header: {
      exchange_of_return_id: returned,
      exchange_credit_minor: credit,
      sold_on: DAY.returned,
    },
  });
  const shopPays = Math.max(0, input.value - input.price);
  if (shopPays > 0) {
    await refund(db, people, shopPays, { customer_return_id: returned });
  }
  return { returned, replacement, customerPays: input.price - credit, shopPays };
};

const cancel = async (db: Db, people: People, sale: Sale, cash: number): Promise<void> => {
  await insert(db, "sale_cancellations", {
    sale_id: sale.id,
    cancelled_on: DAY.returned,
    reason: "Withdrawn",
    refunded_minor: cash,
    created_by: people.owner,
  });
  await closeLine(db, sale, "cancelled");
  await movePhone(db, {
    device: sale.device,
    trigger: "sale_cancelled",
    ref: { type: "sale_cancellation", id: sale.id },
    on: DAY.returned,
    by: people.owner,
  });
  if (cash > 0) {
    await refund(db, people, cash, { sale_cancellation_id: sale.id });
  }
};

type VoidInput = { sale: Sale; returned: string; refunded: number; exchange?: Exchange };

/** The Owner voids a return on the day it was entered (document 08 §3.7). */
const voidReturn = async (db: Db, people: People, input: VoidInput): Promise<void> => {
  // The replacement sale is cancelled first: its phone must be back before the return is undone.
  if (input.exchange) {
    await cancel(db, people, input.exchange.replacement, input.exchange.customerPays);
  }
  await db.query(`update customer_returns set ${VOID} where id = $1`, [input.returned]);
  await db.query("update sale_lines set closed_at = null, closed_reason = null where id = $1", [
    input.sale.line,
  ]);
  await db.query("update sales set status = 'completed', version = version + 1 where id = $1", [
    input.sale.id,
  ]);
  await movePhone(db, {
    device: input.sale.device,
    trigger: "return_voided",
    ref: { type: "customer_return", id: input.returned },
    on: DAY.returned,
    by: people.owner,
  });
  if (input.refunded > 0) {
    await pay(db, {
      kind: "customer_refund_reversal",
      amount: input.refunded,
      party: { customer_id: people.customer },
      target: { customer_return_id: input.returned },
      by: people.owner,
    });
  }
};

const writeOff = async (db: Db, people: People, device: string, cost: number): Promise<void> => {
  const id = newId();
  await insert(db, "stock_adjustments", {
    id,
    adjustment_no: `ADJ-${next()}`,
    device_id: device,
    adjusted_on: DAY.sold,
    action: "write_off",
    from_status: "in_stock",
    to_status: "written_off",
    reason: "Stolen",
    loss_minor: cost,
    created_by: people.owner,
  });
  await movePhone(db, {
    device,
    trigger: "write_off",
    ref: { type: "adjustment", id },
    on: DAY.sold,
    by: people.owner,
  });
};

/** A staff sale below the price limit, which needs the Owner's approval (FR-SAL-033). */
const sellWithApproval = async (
  db: Db,
  people: People,
  device: string,
): Promise<{ sale: Sale; approval: string }> => {
  const approval = newId();
  await insert(db, "sale_approvals", {
    id: approval,
    approved_by: people.owner,
    requested_by: people.staff,
    request_hash: Buffer.alloc(32, 1),
    expires_at: new Date(Date.now() + 300_000),
    used_at: new Date(),
  });
  // Target 100, limit 10 percent: anything under 90 needs approval. Sold for 85.
  const sale = await sell(db, people, {
    device,
    price: 85,
    seller: people.staff,
    header: { staff_limit_percent: 10, approval_id: approval },
  });
  return { sale, approval };
};

// ---- The whole shop ------------------------------------------------------------------------------

export type HealthyShop = {
  readonly people: People;
  readonly purchase: Purchase;
  readonly openingBatch: Batch;
  /** In stock, never sold. */
  readonly onShelf: string;
  readonly plainSale: Sale;
  readonly discountedSale: Sale;
  readonly refundReturn: { readonly sale: Sale; readonly id: string };
  readonly exchange: Exchange & { readonly sale: Sale };
  readonly cancelledSale: Sale;
  readonly voidedReturn: { readonly sale: Sale; readonly id: string };
  readonly voidedExchange: Exchange & { readonly sale: Sale };
  readonly supplierReturn: string;
  readonly voidedSupplierReturn: string;
  readonly voidedPurchase: Purchase;
  readonly voidedBatch: Batch;
  readonly approved: { readonly sale: Sale; readonly approval: string };
  /** The first sale under the second prefix, after the audited change of the counter. */
  readonly afterPrefixChange: Sale;
};

export const buildHealthyShop = async (db: Db): Promise<HealthyShop> => {
  const people = await insertPeople(db);
  const purchase = await buy(db, people, 24, 80);
  const phone = (index: number): string => {
    const device = purchase.devices[index];
    if (device === undefined) {
      throw new Error("the purchase has too few phones for the story");
    }
    return device;
  };

  const plainSale = await sell(db, people, { device: phone(0), price: 100 });
  const discountedSale = await sell(db, people, { device: phone(1), price: 100, discount: 5 });

  // A return for a refund of 90: the shop keeps a fee of 10.
  const refunded = await sell(db, people, { device: phone(2), price: 100 });
  const refundReturn = { sale: refunded, id: await returnForRefund(db, people, refunded, 90) };

  // The three exchange cases of SRS §11.2, and an exchange of an exchanged phone.
  const dearerFrom = await sell(db, people, { device: phone(3), price: 100 });
  const dearer = await exchange(db, people, {
    sale: dearerFrom,
    value: 90,
    device: phone(4),
    price: 120,
  });
  const cheaperFrom = await sell(db, people, { device: phone(5), price: 100 });
  await exchange(db, people, { sale: cheaperFrom, value: 90, device: phone(6), price: 70 });
  const sameFrom = await sell(db, people, { device: phone(7), price: 100 });
  const same = await exchange(db, people, {
    sale: sameFrom,
    value: 90,
    device: phone(8),
    price: 90,
  });
  await exchange(db, people, { sale: same.replacement, value: 80, device: phone(9), price: 100 });

  const cancelledSale = await sell(db, people, { device: phone(10), price: 100 });
  await cancel(db, people, cancelledSale, 100);

  // A return that was voided, and entered again correctly.
  const voidedFrom = await sell(db, people, { device: phone(11), price: 100 });
  const voidedReturnId = await returnForRefund(db, people, voidedFrom, 90);
  await voidReturn(db, people, { sale: voidedFrom, returned: voidedReturnId, refunded: 90 });
  const reenteredFrom = await sell(db, people, { device: phone(12), price: 100 });
  const firstTry = await returnForRefund(db, people, reenteredFrom, 50);
  await voidReturn(db, people, { sale: reenteredFrom, returned: firstTry, refunded: 50 });
  await returnForRefund(db, people, reenteredFrom, 95);

  // An exchange that was voided: the replacement sale is cancelled with it.
  const voidedExchangeFrom = await sell(db, people, { device: phone(13), price: 100 });
  const voidedExchange = await exchange(db, people, {
    sale: voidedExchangeFrom,
    value: 90,
    device: phone(14),
    price: 120,
  });
  await voidReturn(db, people, {
    sale: voidedExchangeFrom,
    returned: voidedExchange.returned,
    refunded: 0,
    exchange: voidedExchange,
  });

  const supplierReturn = await returnToSupplier(db, people, {
    purchase: purchase.id,
    device: phone(15),
    amount: 60,
    cost: 80,
  });
  const voidedSupplierReturn = await returnToSupplier(db, people, {
    purchase: purchase.id,
    device: phone(16),
    amount: 80,
    cost: 80,
  });
  await voidSupplierReturn(db, people, { id: voidedSupplierReturn, device: phone(16), amount: 80 });

  await writeOff(db, people, phone(17), 80);
  const approved = await sellWithApproval(db, people, phone(18));

  const voidedPurchase = await buy(db, people, 2, 50);
  await voidPurchase(db, people, voidedPurchase, 100);

  const openingBatch = await importOpeningStock(db, people, 3, 60);
  const voidedBatch = await importOpeningStock(db, people, 2, 40);
  await voidOpeningStock(db, people, voidedBatch);

  // The Owner changes the invoice prefix and the next number: audited, so the jump is expected.
  await insert(db, "audit_log", {
    id: newId(),
    actor_id: people.owner,
    action: "settings.invoicing",
    entity_type: "document_counter",
    reference: "invoice",
    before: JSON.stringify({ prefix: counter.prefix, nextValue: counter.next }),
    after: JSON.stringify({ prefix: "BT", nextValue: 5000 }),
    request_id: "healthy-shop",
  });
  counter.next = 5000;
  const afterPrefixChange = await sell(db, people, { device: phone(19), price: 100 });
  await sell(db, people, { device: phone(20), price: 100 });
  await db.query(
    "update document_counters set prefix = $1, next_value = $2 where key = 'invoice'",
    [counter.prefix, counter.next],
  );

  return {
    people,
    purchase,
    openingBatch,
    onShelf: phone(23),
    plainSale,
    discountedSale,
    refundReturn,
    exchange: { ...dearer, sale: dearerFrom },
    cancelledSale,
    voidedReturn: { sale: voidedFrom, id: voidedReturnId },
    voidedExchange: { ...voidedExchange, sale: voidedExchangeFrom },
    supplierReturn,
    voidedSupplierReturn,
    voidedPurchase,
    voidedBatch,
    approved,
    afterPrefixChange,
  };
};
