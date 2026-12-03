import { formatDocumentCode, formatInvoiceNo, INVOICE_PAD_WIDTH } from "@bt/domain";
import type { DocumentCodeKind } from "@bt/domain";
import { sql } from "drizzle-orm";

import type { Tx } from "../db/database.js";

// Display codes (docs/06-database-design.md §4.2, docs/08-lld.md §1.2).
//
// There are two kinds, and they behave differently on purpose:
// - Invoice numbers run without gaps (SRS FR-SAL-018). They come from one row that the sale's
//   transaction locks; a sale that rolls back gives its number back.
// - Every other code comes from a PostgreSQL sequence. A sequence takes no lock, so it can be used
//   at any point of a command; a command that rolls back leaves a gap, which is harmless.

export type InvoiceNumber = {
  /** The prefix in force when the number was taken. Stored on the sale. */
  readonly prefix: string;
  readonly sequence: bigint;
  /** As printed, for example `BT-01001`. */
  readonly invoiceNo: string;
};

type CounterRow = { prefix: string; sequence: bigint; pad_width: number } & Record<string, unknown>;

/**
 * Takes the next invoice number.
 *
 * This locks the counter row until the transaction ends, so every other sale waits behind it:
 * call it last, after every other lock (docs/06-database-design.md §7, step 3).
 */
export const nextInvoice = async (tx: Tx): Promise<InvoiceNumber> => {
  const result = await tx.execute<CounterRow>(
    sql`UPDATE document_counters SET next_value = next_value + 1 WHERE key = 'invoice'
        RETURNING prefix, next_value - 1 AS sequence, pad_width`,
  );
  const row = result.rows[0];
  if (row === undefined) {
    throw new Error("The invoice counter row is missing: the database was not seeded.");
  }
  // The printed width is fixed in the domain rule and in the check on `sales.invoice_no`. If the
  // column ever said otherwise, the number printed here would be refused by that check.
  if (row.pad_width !== INVOICE_PAD_WIDTH) {
    throw new Error(
      `document_counters.pad_width is ${String(row.pad_width)}, but invoice numbers are printed with ${String(INVOICE_PAD_WIDTH)} digits.`,
    );
  }
  return {
    prefix: row.prefix,
    sequence: row.sequence,
    invoiceNo: formatInvoiceNo(row.prefix, row.sequence),
  };
};

/** The invoice counter as it stands: the prefix in force and the number the next sale gets. */
export type InvoiceCounter = { readonly prefix: string; readonly nextValue: bigint };

type CounterState = { prefix: string; next_value: bigint } & Record<string, unknown>;
type HighestRow = { highest: bigint | null } & Record<string, unknown>;

const toCounter = (row: CounterState | undefined): InvoiceCounter => {
  if (row === undefined) {
    throw new Error("The invoice counter row is missing: the database was not seeded.");
  }
  return { prefix: row.prefix, nextValue: row.next_value };
};

/** Reads the counter without locking it, to show it. */
export const readInvoiceCounter = async (tx: Tx): Promise<InvoiceCounter> => {
  const result = await tx.execute<CounterState>(
    sql`SELECT prefix, next_value FROM document_counters WHERE key = 'invoice'`,
  );
  return toCounter(result.rows[0]);
};

/**
 * Sets the invoice prefix, the next number, or both; what is not given stays (SRS FR-SAL-019).
 *
 * The counter row is locked first, so a sale that is taking a number finishes before the change
 * and none is issued twice; like `nextInvoice`, this is the last lock a transaction takes. The new
 * next number must be above every number already used with the new prefix, or the next sale would
 * fail on it: the answer is then `in_use` and nothing is changed.
 */
export const changeInvoiceCounter = async (
  tx: Tx,
  change: { readonly prefix?: string | undefined; readonly nextValue?: bigint | undefined },
): Promise<{ before: InvoiceCounter; after: InvoiceCounter } | "in_use"> => {
  const locked = await tx.execute<CounterState>(
    sql`SELECT prefix, next_value FROM document_counters WHERE key = 'invoice' FOR NO KEY UPDATE`,
  );
  const before = toCounter(locked.rows[0]);
  const after = {
    prefix: change.prefix ?? before.prefix,
    nextValue: change.nextValue ?? before.nextValue,
  };
  const used = await tx.execute<HighestRow>(
    sql`SELECT max(invoice_seq) AS highest FROM sales WHERE invoice_prefix = ${after.prefix}`,
  );
  const highest = used.rows[0]?.highest ?? null;
  if (highest !== null && after.nextValue <= highest) {
    return "in_use";
  }
  await tx.execute(
    sql`UPDATE document_counters
           SET prefix = ${after.prefix}, next_value = ${String(after.nextValue)}::bigint
         WHERE key = 'invoice'`,
  );
  return { before, after };
};

/** The sequence behind each kind of code. Names are fixed here and sent as parameters. */
const SEQUENCES = {
  supplier: "supplier_code_seq",
  customer: "customer_code_seq",
  device: "device_code_seq",
  purchase: "purchase_no_seq",
  payment: "payment_no_seq",
  customer_return: "customer_return_no_seq",
  supplier_return: "supplier_return_no_seq",
  adjustment: "adjustment_no_seq",
  verification: "verification_no_seq",
  import: "import_no_seq",
  opening: "opening_no_seq",
} as const satisfies Record<DocumentCodeKind, string>;

/** The largest run one command may take: the largest import the documents allow. */
const MAX_RESERVED = 5000;

type SequenceRow = { value: bigint } & Record<string, unknown>;

/**
 * Takes `count` codes of one kind in a single statement, in increasing order. For a purchase or
 * an import, which need one code for each phone.
 */
export const reserveCodes = async (
  tx: Tx,
  kind: DocumentCodeKind,
  count: number,
): Promise<string[]> => {
  if (!Number.isInteger(count) || count < 1 || count > MAX_RESERVED) {
    throw new RangeError(`Between 1 and ${String(MAX_RESERVED)} codes can be reserved at once.`);
  }
  const result = await tx.execute<SequenceRow>(
    sql`SELECT nextval(${SEQUENCES[kind]}::regclass) AS value FROM generate_series(1, ${count}::int)`,
  );
  return result.rows
    .map((row) => row.value)
    .sort((left, right) => (left < right ? -1 : 1))
    .map((value) => formatDocumentCode(kind, value));
};

/** Takes the next code of one kind, for example `PAY-000042`. */
export const nextCode = async (tx: Tx, kind: DocumentCodeKind): Promise<string> => {
  const [code] = await reserveCodes(tx, kind, 1);
  if (code === undefined) {
    throw new Error(`The sequence for ${kind} returned no value.`);
  }
  return code;
};
